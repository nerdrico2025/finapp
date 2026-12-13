'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getActiveEntityId } from '@/lib/entity'
import type { Budget } from '@/types'
import { monthlyFixedBills, todayInSaoPaulo, type AlertFrequency } from '@/lib/dashboard/meu-mes'
import {
  buildBudgetOverview, budgetDateRange,
  type BudgetCategoryInfo, type BudgetOverview, type BudgetTx,
} from '@/lib/budgets/core'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BudgetFormData {
  category_id: string
  name: string
  amount: number
}

export type BudgetWithSpending = Omit<Budget, 'spent'> & {
  category: { id: string; name: string; icon: string | null; color: string | null } | null
  spent: number
  percentage: number
}

// ─── Visão da tela Orçamentos ───────────────────────────────────────────────

export interface BudgetPageData extends BudgetOverview {
  /** Receitas fixas cadastradas em Contas e receitas fixas (por mês). */
  fixedIncome: number
  /** false enquanto a coluna entities.monthly_income não existir. */
  incomeSupported: boolean
}

const PAGE = 1000

/**
 * Tudo que a tela Orçamentos precisa: orçamentos, receita informada, gasto do
 * mês atual e média dos 3 meses cheios anteriores. Sem seletor de mês: o
 * orçamento é o plano de agora e vale para todo mês.
 */
export async function getBudgetOverview(): Promise<BudgetPageData | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const entityId = await getActiveEntityId(supabase, user.id)
  const today = todayInSaoPaulo()
  const { from, to } = budgetDateRange(today)

  let budgetQuery = supabase
    .from('budgets')
    .select('id, category_id, name, amount')
    .eq('user_id', user.id)
  if (entityId) budgetQuery = budgetQuery.eq('entity_id', entityId)

  let billQuery = supabase
    .from('bill_alerts')
    .select('amount, frequency')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .eq('type', 'income')
  if (entityId) billQuery = billQuery.eq('entity_id', entityId)

  const catQuery = supabase
    .from('categories')
    .select('id, name, icon, color, parent_id')
    .eq('user_id', user.id)

  const [{ data: budgets }, { data: bills }, { data: catRows }] = await Promise.all([budgetQuery, billQuery, catQuery])
  const categories = (catRows ?? []) as BudgetCategoryInfo[]

  // Natureza 50/30/20 e receita em consultas tolerantes: se a migração ainda
  // não rodou, a tela funciona sem elas.
  const { data: natRows, error: natError } = await supabase
    .from('categories')
    .select('id, nature')
    .eq('user_id', user.id)
  if (!natError && natRows) {
    const nat = new Map((natRows as { id: string; nature: string | null }[]).map(r => [r.id, r.nature]))
    for (const c of categories) c.nature = nat.get(c.id) ?? null
  }

  let income: number | null = null
  let incomeSupported = false
  if (entityId) {
    const { data: ent, error: entError } = await supabase
      .from('entities')
      .select('monthly_income')
      .eq('id', entityId)
      .maybeSingle()
    if (!entError) {
      incomeSupported = true
      const v = (ent as { monthly_income: number | null } | null)?.monthly_income
      income = v != null ? Number(v) : null
    }
  }

  const txs: BudgetTx[] = []
  for (let page = 0; page < 20; page++) {
    let q = supabase
      .from('transactions')
      .select('type, amount, date, category_id')
      .eq('user_id', user.id)
      .in('type', ['income', 'expense'])
      .gte('date', from)
      .lt('date', to)
    if (entityId) q = q.eq('entity_id', entityId)
    const { data, error } = await q.order('id').range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) break
    txs.push(...((data ?? []) as BudgetTx[]))
    if (!data || data.length < PAGE) break
  }

  const overview = buildBudgetOverview({
    today,
    income,
    budgets: (budgets ?? []) as { id: string; category_id: string; name: string; amount: number }[],
    categories,
    txs,
  })

  return {
    ...overview,
    fixedIncome: monthlyFixedBills(((bills ?? []) as { amount: number | null; frequency: AlertFrequency }[])),
    incomeSupported,
  }
}

/** Salva a receita mensal usada como base do orçamento (null apaga). */
export async function setMonthlyIncome(value: number | null) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }
  if (value != null && !(value >= 0)) return { error: 'Valor inválido' }
  const entityId = await getActiveEntityId(supabase, user.id)
  if (!entityId) return { error: 'Nenhuma conta ativa' }
  const { error } = await supabase
    .from('entities')
    .update({ monthly_income: value })
    .eq('id', entityId)
  if (error) {
    if (/monthly_income/.test(error.message)) {
      return { error: 'A receita ainda não pode ser salva: rode a migração 20261213001_compras_e_receita.sql no Supabase.' }
    }
    return { error: error.message }
  }
  revalidatePath('/budgets')
  return { error: null }
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export async function getBudgetsWithSpending(month: number, year: number) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { data: null, error: 'Não autenticado', outsideBudget: 0 }

  const entityId = await getActiveEntityId(supabase, user.id)

  let budgetQuery = supabase
    .from('budgets')
    .select(`*, category:categories(id, name, icon, color)`)
    .eq('user_id', user.id)
    .order('amount', { ascending: false })

  if (entityId) budgetQuery = budgetQuery.eq('entity_id', entityId)

  const { data: rawBudgets, error: budgetsError } = await budgetQuery

  if (budgetsError) return { data: null, error: budgetsError.message, outsideBudget: 0 }
  if (!rawBudgets || rawBudgets.length === 0) return { data: [] as BudgetWithSpending[], error: null, outsideBudget: 0 }

  const pad = (n: number) => String(n).padStart(2, '0')
  const periodStart = `${year}-${pad(month)}-01`
  const lastDay = new Date(year, month, 0).getDate()
  const periodEnd = `${year}-${pad(month)}-${lastDay}`

  let txQuery = supabase
    .from('transactions')
    .select('category_id, amount')
    .eq('user_id', user.id)
    .eq('type', 'expense')
    .gte('date', periodStart)
    .lte('date', periodEnd)

  if (entityId) txQuery = txQuery.eq('entity_id', entityId)

  const { data: transactions } = await txQuery

  // A budget on a parent category should absorb spending from its descendant
  // subcategories at ANY depth (e.g. Financiamento › Imobiliário › Apartamento).
  const budgetedCategoryIds = new Set(rawBudgets.map((b) => b.category_id))

  // Fetch the full category tree (id → parent_id) so we can walk ancestry chains.
  // RLS already scopes this to the current user; no extra entity filter needed.
  const categoryParentMap = new Map<string, string | null>()
  const { data: cats } = await supabase
    .from('categories')
    .select('id, parent_id')
    .eq('user_id', user.id)
  for (const c of (cats ?? []) as { id: string; parent_id: string | null }[]) {
    categoryParentMap.set(c.id, c.parent_id)
  }

  // Resolve a transaction's category to the nearest budgeted category, walking
  // up the parent chain. Checking the category itself first means a subcategory
  // with its OWN budget is charged to itself — the parent never double counts it.
  const resolveBudgetCategory = (categoryId: string): string | null => {
    let current: string | null = categoryId
    const seen = new Set<string>() // guard against cyclical parent links
    while (current && !seen.has(current)) {
      if (budgetedCategoryIds.has(current)) return current
      seen.add(current)
      current = categoryParentMap.get(current) ?? null
    }
    return null
  }

  // For each transaction decide which budget category to charge
  const spentByBudgetCategory = new Map<string, number>()
  // Gasto do mês que não cai em nenhum orçamento (inclui sem categoria).
  let outsideBudget = 0
  for (const tx of transactions ?? []) {
    const chargeId = tx.category_id ? resolveBudgetCategory(tx.category_id) : null
    if (chargeId) {
      spentByBudgetCategory.set(chargeId, (spentByBudgetCategory.get(chargeId) ?? 0) + tx.amount)
    } else {
      outsideBudget += tx.amount
    }
  }

  const enriched = (rawBudgets as unknown as BudgetWithSpending[]).map((budget) => {
    const spent = spentByBudgetCategory.get(budget.category_id) ?? 0
    const percentage = budget.amount > 0 ? (spent / budget.amount) * 100 : 0
    return { ...budget, spent, percentage }
  })

  return { data: enriched, error: null, outsideBudget }
}

export async function createBudget(formData: BudgetFormData) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const entityId = await getActiveEntityId(supabase, user.id)

  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const pad = (n: number) => String(n).padStart(2, '0')
  const periodStart = `${year}-${pad(month)}-01`
  const lastDay = new Date(year, month, 0).getDate()
  const periodEnd = `${year}-${pad(month)}-${lastDay}`

  const { error } = await supabase.from('budgets').insert({
    user_id: user.id,
    entity_id: entityId,
    category_id: formData.category_id,
    name: formData.name,
    amount: formData.amount,
    period_start: periodStart,
    period_end: periodEnd,
    is_recurring: true,
    recurrence_frequency: 'monthly',
    spent: 0,
  })

  if (error) return { error: error.message }
  revalidatePath('/budgets')
  return { error: null }
}

export async function updateBudget(id: string, formData: Partial<BudgetFormData>) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('budgets')
    .update({
      ...(formData.category_id !== undefined && { category_id: formData.category_id }),
      ...(formData.name        !== undefined && { name: formData.name }),
      ...(formData.amount      !== undefined && { amount: formData.amount }),
    })
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) return { error: error.message }
  revalidatePath('/budgets')
  return { error: null }
}

export async function deleteBudget(id: string) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('budgets')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) return { error: error.message }
  revalidatePath('/budgets')
  return { error: null }
}
