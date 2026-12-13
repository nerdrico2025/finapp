/**
 * Orçamentos: cálculos puros (sem Supabase), para teste.
 *
 * O orçamento é um plano mensal fixo por categoria (vale para todo mês, não
 * tem "mês" próprio). A tela compara esse plano com:
 *   - a receita mensal que o usuário informa (% de cada orçamento);
 *   - o gasto real do mês atual (até hoje) → Dentro / Atenção / Fora;
 *   - a média dos 3 meses cheios anteriores → o plano é realista?
 *
 * Um orçamento numa categoria mãe absorve as subcategorias em qualquer
 * profundidade; uma subcategoria com orçamento próprio é cobrada nela mesma.
 */

import { toCategoryNature, type CategoryNature } from '@/lib/constants/category-nature'

export interface BudgetCategoryInfo {
  id: string
  name: string
  icon: string | null
  color: string | null
  parent_id: string | null
  nature?: string | null
}

export interface BudgetInput {
  id: string
  category_id: string
  name: string
  amount: number
}

export interface BudgetTx {
  type: 'income' | 'expense'
  amount: number
  /** YYYY-MM-DD */
  date: string
  category_id: string | null
}

export type BudgetStatus = 'ok' | 'attention' | 'over'

export interface BudgetRow {
  id: string
  category_id: string
  name: string
  categoryName: string | null
  icon: string | null
  color: string | null
  amount: number
  /** Orçado ÷ receita (0–1+). null sem receita informada. */
  shareOfIncome: number | null
  /** Gasto do mês atual até hoje. */
  spentMonth: number
  /** Média mensal dos 3 meses cheios anteriores. */
  avg3: number
  /** spentMonth ÷ amount */
  usedPct: number
  status: BudgetStatus
  /** A média dos últimos 3 meses passa do orçado (plano apertado). */
  avgAbove: boolean
  nature: CategoryNature | null
}

export interface UnbudgetedRow {
  category_id: string | null
  name: string
  icon: string | null
  color: string | null
  spentMonth: number
  avg3: number
  /** Valor sugerido: o maior entre a média e o mês atual, arredondado p/ cima a R$ 50. */
  suggested: number
}

export interface NatureGroup {
  nature: CategoryNature | null
  rows: BudgetRow[]
  amount: number
  spentMonth: number
  shareOfIncome: number | null
}

export interface BudgetOverview {
  income: number | null
  totalBudget: number
  totalSpentMonth: number
  totalAvg3: number
  /** receita − total orçado. null sem receita. */
  unplanned: number | null
  shareOfIncome: number | null
  rows: BudgetRow[]
  groups: NatureGroup[]
  unbudgeted: UnbudgetedRow[]
  unbudgetedMonth: number
  unbudgetedAvg3: number
  counts: Record<BudgetStatus, number>
  /** Receita real: média dos 3 meses cheios anteriores. */
  avgIncome3: number
  month: { month: number; year: number; day: number; days: number }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Do 1º dia do 3º mês anterior até o fim do mês de `today` (exclusivo). */
export function budgetDateRange(today: string): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number)
  const idx = y * 12 + (m - 1)
  const s = idx - 3
  const e = idx + 1
  return {
    from: `${Math.floor(s / 12)}-${pad((s % 12) + 1)}-01`,
    to: `${Math.floor(e / 12)}-${pad((e % 12) + 1)}-01`,
  }
}

export function statusFor(spent: number, amount: number): BudgetStatus {
  if (amount <= 0) return spent > 0 ? 'over' : 'ok'
  if (spent > amount) return 'over'
  if (spent >= amount * 0.8) return 'attention'
  return 'ok'
}

export function suggestAmount(avg: number): number {
  if (avg <= 0) return 0
  return Math.ceil(avg / 50) * 50
}

export function buildBudgetOverview(input: {
  today: string
  income: number | null
  budgets: BudgetInput[]
  categories: BudgetCategoryInfo[]
  txs: BudgetTx[]
}): BudgetOverview {
  const { today, budgets, categories, txs } = input
  const income = input.income != null && input.income > 0 ? input.income : null
  const [y, m, d] = today.split('-').map(Number)
  const monthPrefix = `${y}-${pad(m)}`
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()

  const cats = new Map(categories.map(c => [c.id, c]))
  const budgeted = new Set(budgets.map(b => b.category_id))

  const walk = (id: string | null, stop: (c: string) => boolean): string | null => {
    let cur = id
    const seen = new Set<string>()
    while (cur && !seen.has(cur)) {
      if (stop(cur)) return cur
      seen.add(cur)
      cur = cats.get(cur)?.parent_id ?? null
    }
    return null
  }
  const rootOf = (id: string | null): string | null => walk(id, c => !cats.get(c)?.parent_id)
  const natureOf = (id: string): CategoryNature | null => {
    const n = walk(id, c => toCategoryNature(cats.get(c)?.nature) != null)
    return n ? toCategoryNature(cats.get(n)?.nature) : null
  }

  const month = new Map<string, number>()
  const past = new Map<string, number>()
  const unMonth = new Map<string, number>()
  const unPast = new Map<string, number>()
  let incomePast = 0

  for (const t of txs) {
    const amount = Number(t.amount)
    const isMonth = t.date.startsWith(monthPrefix)
    if (t.type === 'income') {
      if (!isMonth && t.date < monthPrefix) incomePast += amount
      continue
    }
    if (!isMonth && t.date > monthPrefix) continue // futuro (lançamento agendado)
    const charge = walk(t.category_id, c => budgeted.has(c))
    if (charge) {
      const target = isMonth ? month : past
      target.set(charge, (target.get(charge) ?? 0) + amount)
    } else {
      const key = rootOf(t.category_id) ?? '__none__'
      const target = isMonth ? unMonth : unPast
      target.set(key, (target.get(key) ?? 0) + amount)
    }
  }

  const rows: BudgetRow[] = budgets.map(b => {
    const cat = cats.get(b.category_id)
    const spentMonth = month.get(b.category_id) ?? 0
    const avg3 = (past.get(b.category_id) ?? 0) / 3
    const amount = Number(b.amount)
    return {
      id: b.id,
      category_id: b.category_id,
      name: b.name,
      categoryName: cat?.name ?? null,
      icon: cat?.icon ?? null,
      color: cat?.color ?? null,
      amount,
      shareOfIncome: income ? amount / income : null,
      spentMonth,
      avg3,
      usedPct: amount > 0 ? spentMonth / amount : 0,
      status: statusFor(spentMonth, amount),
      avgAbove: avg3 > amount * 1.05,
      nature: natureOf(b.category_id),
    }
  }).sort((a, b) => b.amount - a.amount)

  const ORDER: (CategoryNature | null)[] = ['essencial', 'estilo_de_vida', 'financeiro', null]
  const groups: NatureGroup[] = ORDER.map(nature => {
    const gr = rows.filter(r => r.nature === nature)
    const amount = gr.reduce((s, r) => s + r.amount, 0)
    return {
      nature,
      rows: gr,
      amount,
      spentMonth: gr.reduce((s, r) => s + r.spentMonth, 0),
      shareOfIncome: income ? amount / income : null,
    }
  }).filter(g => g.rows.length > 0)

  const unKeys = new Set(Array.from(unMonth.keys()).concat(Array.from(unPast.keys())))
  const unbudgeted: UnbudgetedRow[] = Array.from(unKeys).map(key => {
    const cat = key === '__none__' ? null : cats.get(key)
    const avg3 = (unPast.get(key) ?? 0) / 3
    const spentMonth = unMonth.get(key) ?? 0
    return {
      category_id: cat?.id ?? null,
      name: cat?.name ?? 'Sem categoria',
      icon: cat?.icon ?? null,
      color: cat?.color ?? null,
      spentMonth,
      avg3,
      suggested: suggestAmount(Math.max(avg3, spentMonth)),
    }
  }).filter(r => r.spentMonth > 0 || r.avg3 > 0)
    .sort((a, b) => Math.max(b.avg3, b.spentMonth) - Math.max(a.avg3, a.spentMonth))

  const totalBudget = rows.reduce((s, r) => s + r.amount, 0)
  const counts: Record<BudgetStatus, number> = { ok: 0, attention: 0, over: 0 }
  for (const r of rows) counts[r.status]++

  return {
    income,
    totalBudget,
    totalSpentMonth: rows.reduce((s, r) => s + r.spentMonth, 0),
    totalAvg3: rows.reduce((s, r) => s + r.avg3, 0),
    unplanned: income != null ? income - totalBudget : null,
    shareOfIncome: income ? totalBudget / income : null,
    rows,
    groups,
    unbudgeted,
    unbudgetedMonth: unbudgeted.reduce((s, r) => s + r.spentMonth, 0),
    unbudgetedAvg3: unbudgeted.reduce((s, r) => s + r.avg3, 0),
    counts,
    avgIncome3: incomePast / 3,
    month: { month: m, year: y, day: d, days },
  }
}
