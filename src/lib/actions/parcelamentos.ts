'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getActiveEntityId } from '@/lib/entity'
import { todayInSaoPaulo } from '@/lib/dashboard/meu-mes'
import {
  addMonths, buildCardPlans, buildManualPlan, buildOverview, dueDateOf, matchNeedle, matchWindow,
  type CardTx, type InstallmentsOverview, type ManualKind, type ManualPlanRow, type MatchTx, type PaymentRow,
} from '@/lib/parcelamentos/core'

type Supabase = Awaited<ReturnType<typeof createClient>>

// installment_plans não está no Database tipado (src/types/index.ts é mantido
// à mão); mesmo atalho usado em category_rules.
function table(supabase: Supabase, name: string) {
  return (supabase as unknown as { from: (t: string) => any }).from(name)
}

const PAGE = 1000
const MAX_PAGES = 20
/** Janela de transações lidas para montar as compras do cartão. */
const CARD_LOOKBACK_MONTHS = 30

export interface ParcelamentosData extends InstallmentsOverview {
  today: string
  manualPlans: ManualPlanRow[]
  /** A tabela installment_plans ainda não foi criada no Supabase. */
  tableMissing: boolean
  /** A tabela installment_payments (uma linha por parcela) ainda não existe. */
  paymentsMissing: boolean
}

function isKindCheck(error: { code?: string; message?: string } | null): boolean {
  return !!error && error.code === '23514' && /kind/.test(error.message ?? '')
}

const kindCheckMsg = 'O tipo "Compras" ainda não está liberado no Supabase. Rode a migração 20261213001_compras_e_receita.sql.'

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  if (error.code === '23514') return false
  return error.code === '42P01' || error.code === 'PGRST205' || /installment_plans/.test(error.message ?? '')
}

async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const entityId = await getActiveEntityId(supabase, user.id)
  return { supabase, user, entityId }
}

async function fetchCardTxs(supabase: Supabase, userId: string, entityId: string | null, today: string): Promise<CardTx[]> {
  const from = addMonths(today, -CARD_LOOKBACK_MONTHS)
  const out: CardTx[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = supabase
      .from('transactions')
      .select('id, date, amount, description, account_id, account:accounts!account_id(name, type)')
      .eq('user_id', userId)
      .eq('type', 'expense')
      .eq('is_mirror', false)
      .neq('status', 'cancelled')
      .gte('date', from)
      .like('description', '%/%')
    if (entityId) q = q.eq('entity_id', entityId)
    const { data, error } = await q.order('id').range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as unknown as {
      id: string; date: string; amount: number; description: string | null; account_id: string
      account: { name: string; type: string } | null
    }[]
    for (const r of rows) {
      out.push({
        id: r.id, date: r.date, amount: Number(r.amount), description: r.description,
        account_id: r.account_id, account_name: r.account?.name ?? null, account_type: r.account?.type ?? null,
      })
    }
    if (rows.length < PAGE) break
  }
  return out
}

async function fetchManualPlans(supabase: Supabase, userId: string, entityId: string | null) {
  let q = table(supabase, 'installment_plans').select('*').eq('user_id', userId).order('created_at')
  if (entityId) q = q.eq('entity_id', entityId)
  const { data, error } = await q
  if (isMissingTable(error)) return { plans: [] as ManualPlanRow[], tableMissing: true }
  if (error) throw new Error(error.message)
  return { plans: (data ?? []) as ManualPlanRow[], tableMissing: false }
}

async function fetchPayments(supabase: Supabase, planIds: string[]): Promise<PaymentRow[] | null> {
  if (planIds.length === 0) return []
  const { data, error } = await table(supabase, 'installment_payments')
    .select('plan_id, number, paid_at, amount, transaction_id')
    .in('plan_id', planIds)
    .limit(10000)
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || /installment_payments/.test(error.message ?? '')) return null
    throw new Error(error.message)
  }
  return (data ?? []) as PaymentRow[]
}

/** Transações vinculadas às parcelas (para mostrar descrição e data). */
async function fetchTxsByIds(supabase: Supabase, ids: string[]): Promise<MatchTx[]> {
  if (ids.length === 0) return []
  const out: MatchTx[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from('transactions').select('id, date, amount, description').in('id', ids.slice(i, i + 200))
    for (const t of (data ?? []) as MatchTx[]) out.push({ ...t, amount: Number(t.amount) })
  }
  return out
}

/** Despesas que podem ser parcela do plano. O filtro fino fica em matchCandidates. */
async function fetchMatchTxs(supabase: Supabase, userId: string, entityId: string | null, plan: ManualPlanRow): Promise<MatchTx[]> {
  const needle = matchNeedle(plan)
  if (!needle) return []
  const word = needle.split(' ').sort((a, b) => b.length - a.length)[0]
  const { from, to } = matchWindow(plan)
  let q = supabase
    .from('transactions')
    .select('id, date, amount, description')
    .eq('user_id', userId)
    .eq('type', 'expense')
    .eq('is_mirror', false)
    .neq('status', 'cancelled')
    .gte('date', from)
    .lte('date', to)
    .ilike('description', `%${word}%`)
    .limit(1000)
  if (entityId) q = q.eq('entity_id', entityId)
  const { data } = await q
  return ((data ?? []) as MatchTx[]).map(t => ({ ...t, amount: Number(t.amount) }))
}

export async function getParcelamentos(): Promise<ParcelamentosData | null> {
  const ctx = await getContext()
  if (!ctx) return null
  const { supabase, user, entityId } = ctx
  const today = todayInSaoPaulo()

  const [cardTxs, { plans: manualPlans, tableMissing }] = await Promise.all([
    fetchCardTxs(supabase, user.id, entityId, today),
    fetchManualPlans(supabase, user.id, entityId),
  ])
  const [payments, matches] = await Promise.all([
    fetchPayments(supabase, manualPlans.map(p => p.id)),
    Promise.all(manualPlans.map(p => fetchMatchTxs(supabase, user.id, entityId, p))),
  ])
  const linked = new Set((payments ?? []).map(p => p.transaction_id).filter((id): id is string => !!id))
  const known = new Set(matches.flat().map(t => t.id))
  const linkedTxs = await fetchTxsByIds(supabase, Array.from(linked).filter(id => !known.has(id)))

  const plans = [
    ...buildCardPlans(cardTxs),
    ...manualPlans.map((p, i) => buildManualPlan(p, payments, [...matches[i], ...linkedTxs], today, linked)),
  ]
  return { ...buildOverview(plans, today), today, manualPlans, tableMissing, paymentsMissing: !tableMissing && payments === null }
}

// ─── Cadastro manual ──────────────────────────────────────────────────────────

export interface InstallmentPlanFormData {
  name: string
  kind: ManualKind
  installment_amount: number
  total_installments: number
  paid_installments: number
  first_due_date: string
  match_text?: string | null
  outstanding_balance?: number | null
  balance_as_of?: string | null
  contemplated?: boolean
  credit_value?: number | null
  notes?: string | null
}

const KINDS: ManualKind[] = ['purchase', 'financing', 'consortium', 'loan', 'debt', 'other']

function validate(d: InstallmentPlanFormData): string | null {
  if (!d.name?.trim()) return 'Informe um nome.'
  if (!KINDS.includes(d.kind)) return 'Tipo inválido.'
  if (!(d.installment_amount > 0)) return 'Informe o valor da parcela.'
  if (!Number.isInteger(d.total_installments) || d.total_installments < 1 || d.total_installments > 600) return 'Total de parcelas deve ser entre 1 e 600.'
  if (!Number.isInteger(d.paid_installments) || d.paid_installments < 0 || d.paid_installments > d.total_installments) return 'Parcelas pagas não pode passar do total.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.first_due_date ?? '')) return 'Informe o vencimento da 1ª parcela.'
  return null
}

function toRow(d: InstallmentPlanFormData) {
  const isConsortium = d.kind === 'consortium'
  return {
    name: d.name.trim(),
    kind: d.kind,
    installment_amount: d.installment_amount,
    total_installments: d.total_installments,
    paid_installments: d.paid_installments,
    first_due_date: d.first_due_date,
    match_text: d.match_text?.trim() || null,
    outstanding_balance: d.outstanding_balance ?? null,
    balance_as_of: d.outstanding_balance != null ? (d.balance_as_of || todayInSaoPaulo()) : null,
    contemplated: isConsortium ? !!d.contemplated : false,
    credit_value: isConsortium ? d.credit_value ?? null : null,
    notes: d.notes?.trim() || null,
  }
}

const missingMsg = 'A tabela de parcelamentos ainda não existe no Supabase. Rode a migração 20261212001_installment_plans.sql.'

export async function createInstallmentPlan(d: InstallmentPlanFormData) {
  const err = validate(d)
  if (err) return { error: err }
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const today = todayInSaoPaulo()
  const { data, error } = await table(ctx.supabase, 'installment_plans').insert({
    ...toRow(d),
    user_id: ctx.user.id,
    entity_id: ctx.entityId,
    paid_through: today,
  }).select('id, first_due_date').single()
  if (error) return { error: isKindCheck(error) ? kindCheckMsg : isMissingTable(error) ? missingMsg : error.message }
  // "Já pagas" vira as parcelas 1..N pagas.
  if (d.paid_installments > 0 && data) {
    const rows = Array.from({ length: d.paid_installments }, (_, i) => {
      const due = dueDateOf(data, i + 1)
      return {
        plan_id: data.id, user_id: ctx.user.id, entity_id: ctx.entityId, number: i + 1,
        paid_at: due < today ? due : today, amount: d.installment_amount,
      }
    })
    const { error: payErr } = await table(ctx.supabase, 'installment_payments').insert(rows)
    if (payErr && !/installment_payments/.test(payErr.message ?? '') && payErr.code !== '42P01' && payErr.code !== 'PGRST205') {
      return { error: payErr.message }
    }
  }
  revalidatePath('/parcelamentos')
  return { error: null }
}

/**
 * Editar não mexe nas parcelas pagas (elas são marcadas na lista de
 * parcelas), só apaga as que ficarem acima do novo total.
 */
export async function updateInstallmentPlan(id: string, d: InstallmentPlanFormData) {
  const err = validate({ ...d, paid_installments: 0 })
  if (err) return { error: err }
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const { paid_installments: _legacy, ...row } = toRow(d)
  const { error } = await table(ctx.supabase, 'installment_plans')
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: isKindCheck(error) ? kindCheckMsg : error.message }
  await table(ctx.supabase, 'installment_payments').delete().eq('plan_id', id).gt('number', d.total_installments)
  revalidatePath('/parcelamentos')
  return { error: null }
}

export async function deleteInstallmentPlan(id: string) {
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const { error } = await table(ctx.supabase, 'installment_plans').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidatePath('/parcelamentos')
  return { error: null }
}

// ─── Parcelas ─────────────────────────────────────────────────────────────────

const paymentsMissingMsg = 'Para marcar parcelas uma a uma, rode a migração 20261213002_installment_payments.sql no Supabase.'

async function loadPlan(supabase: Supabase, id: string) {
  const { data, error } = await table(supabase, 'installment_plans').select('*').eq('id', id).maybeSingle()
  if (error || !data) return { plan: null, error: error?.message ?? 'Parcelamento não encontrado' }
  return { plan: data as ManualPlanRow, error: null }
}

export interface MarkPaidEntry {
  number: number
  /** Transação do extrato que pagou a parcela (confirmação de sugestão). */
  transactionId?: string | null
}

/** Marca parcelas como pagas: um clique na lista ou confirmação de sugestões. */
export async function markInstallmentsPaid(planId: string, entries: MarkPaidEntry[]) {
  if (entries.length === 0) return { error: null }
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const { supabase, user, entityId } = ctx
  const { plan, error } = await loadPlan(supabase, planId)
  if (!plan) return { error }
  const today = todayInSaoPaulo()

  const txIds = entries.map(e => e.transactionId).filter((id): id is string => !!id)
  const txs = new Map((await fetchTxsByIds(supabase, txIds)).map(t => [t.id, t]))

  const rows = []
  for (const e of entries) {
    if (!Number.isInteger(e.number) || e.number < 1 || e.number > plan.total_installments) return { error: 'Parcela inválida.' }
    const tx = e.transactionId ? txs.get(e.transactionId) : undefined
    if (e.transactionId && !tx) return { error: 'Transação não encontrada.' }
    const due = dueDateOf(plan, e.number)
    rows.push({
      plan_id: plan.id, user_id: user.id, entity_id: entityId, number: e.number,
      paid_at: tx ? tx.date : due < today ? due : today,
      amount: tx ? Math.abs(tx.amount) : Number(plan.installment_amount),
      transaction_id: tx ? tx.id : null,
    })
  }
  const { error: upErr } = await table(supabase, 'installment_payments').upsert(rows, { onConflict: 'plan_id,number' })
  if (upErr) {
    if (upErr.code === '42P01' || upErr.code === 'PGRST205' || /installment_payments/.test(upErr.message ?? '')) return { error: paymentsMissingMsg }
    if (upErr.code === '23505') return { error: 'Essa transação já foi usada em outra parcela.' }
    return { error: upErr.message }
  }
  revalidatePath('/parcelamentos')
  return { error: null }
}

/** Volta uma parcela para pendente. */
export async function unmarkInstallmentPaid(planId: string, number: number) {
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const { error } = await table(ctx.supabase, 'installment_payments').delete().eq('plan_id', planId).eq('number', number)
  if (error) return { error: error.message }
  revalidatePath('/parcelamentos')
  return { error: null }
}

/** "Não é esta": a transação deixa de ser sugerida para este parcelamento. */
export async function dismissSuggestion(planId: string, transactionId: string) {
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const { plan, error } = await loadPlan(ctx.supabase, planId)
  if (!plan) return { error }
  const ignored = Array.from(new Set([...(plan.ignored_transaction_ids ?? []), transactionId]))
  const { error: upErr } = await table(ctx.supabase, 'installment_plans')
    .update({ ignored_transaction_ids: ignored, updated_at: new Date().toISOString() })
    .eq('id', planId)
  if (upErr) return { error: /ignored_transaction_ids/.test(upErr.message ?? '') ? paymentsMissingMsg : upErr.message }
  revalidatePath('/parcelamentos')
  return { error: null }
}
