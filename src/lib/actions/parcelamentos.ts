'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getActiveEntityId } from '@/lib/entity'
import { todayInSaoPaulo } from '@/lib/dashboard/meu-mes'
import {
  addMonths, buildCardPlans, buildManualPlan, buildOverview,
  type CardTx, type InstallmentsOverview, type ManualKind, type ManualPlanRow, type MatchTx,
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

async function fetchMatchTxs(supabase: Supabase, userId: string, entityId: string | null, plan: ManualPlanRow): Promise<MatchTx[]> {
  const text = plan.match_text?.trim()
  if (!text) return []
  // O filtro fino (acentos, valor) é feito em matchPayments; aqui só reduz.
  const firstWord = text.split(/\s+/).sort((a, b) => b.length - a.length)[0].replace(/[%_,()]/g, '')
  let q = supabase
    .from('transactions')
    .select('id, date, amount, description')
    .eq('user_id', userId)
    .eq('type', 'expense')
    .eq('is_mirror', false)
    .neq('status', 'cancelled')
    .gt('date', plan.paid_through)
    .ilike('description', `%${firstWord}%`)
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
  const matches = await Promise.all(manualPlans.map(p => fetchMatchTxs(supabase, user.id, entityId, p)))

  const plans = [
    ...buildCardPlans(cardTxs),
    ...manualPlans.map((p, i) => buildManualPlan(p, matches[i])),
  ]
  return { ...buildOverview(plans, today), today, manualPlans, tableMissing }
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
  const { error } = await table(ctx.supabase, 'installment_plans').insert({
    ...toRow(d),
    user_id: ctx.user.id,
    entity_id: ctx.entityId,
    paid_through: todayInSaoPaulo(),
  })
  if (error) return { error: isKindCheck(error) ? kindCheckMsg : isMissingTable(error) ? missingMsg : error.message }
  revalidatePath('/parcelamentos')
  return { error: null }
}

/**
 * Editar redefine a contagem: o número de parcelas pagas digitado passa a
 * valer a partir de hoje (paid_through = hoje), para não somar de novo o que
 * o extrato já tinha reconhecido.
 */
export async function updateInstallmentPlan(id: string, d: InstallmentPlanFormData) {
  const err = validate(d)
  if (err) return { error: err }
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const { error } = await table(ctx.supabase, 'installment_plans')
    .update({ ...toRow(d), paid_through: todayInSaoPaulo(), updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: isKindCheck(error) ? kindCheckMsg : error.message }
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

/** Marca (+1) ou desmarca (−1) uma parcela como paga. */
export async function adjustPaidInstallments(id: string, delta: 1 | -1) {
  const ctx = await getContext()
  if (!ctx) return { error: 'Não autenticado' }
  const { supabase, user, entityId } = ctx
  const { data, error } = await table(supabase, 'installment_plans').select('*').eq('id', id).maybeSingle()
  if (error || !data) return { error: error?.message ?? 'Parcelamento não encontrado' }
  const plan = data as ManualPlanRow
  const current = buildManualPlan(plan, await fetchMatchTxs(supabase, user.id, entityId, plan)).paid
  const next = Math.max(0, Math.min(plan.total_installments, current + delta))
  const { error: upErr } = await table(supabase, 'installment_plans')
    .update({ paid_installments: next, paid_through: todayInSaoPaulo(), updated_at: new Date().toISOString() })
    .eq('id', id)
  if (upErr) return { error: upErr.message }
  revalidatePath('/parcelamentos')
  return { error: null }
}
