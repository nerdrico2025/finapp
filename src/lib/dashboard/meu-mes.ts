/**
 * "Meu mês" (Início do PF): cálculos puros, sem Supabase, para teste.
 *
 * Responde às três perguntas da tela:
 *   - Quanto entrou?   receitas do mês, por categoria mãe
 *   - Para onde foi?   despesas do mês, por categoria mãe
 *   - Como está a saúde? taxa de poupança, reserva e peso das contas fixas
 *
 * Só entram transações income/expense (transferências e aplicações/resgates
 * nunca são receita nem despesa). A média e a saúde usam os 3 meses cheios
 * anteriores ao mês escolhido.
 */

export type MeuMesTxType = 'income' | 'expense'

export interface MeuMesCategory {
  id: string
  name: string
  icon: string | null
  color: string | null
  parent_id: string | null
}

export interface MeuMesTx {
  type: MeuMesTxType
  amount: number
  /** YYYY-MM-DD */
  date: string
  category: MeuMesCategory | null
}

export type AlertFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'

export interface FixedBill {
  amount: number | null
  frequency: AlertFrequency
}

export interface MeuMesInput {
  month: number
  year: number
  /** Hoje em America/Sao_Paulo, YYYY-MM-DD. */
  today: string
  txs: MeuMesTx[]
  /** Categorias mães citadas por parent_id nas transações. */
  parents: Map<string, MeuMesCategory>
  /** Saldo total (regra única: contas correntes, poupança, carteiras e cartões). */
  liquidBalance: number
  /** Alertas de despesa ativos (contas fixas). */
  fixedBills: FixedBill[]
  /** id da categoria → natureza 50/30/20 (só as mães têm). Opcional. */
  natures?: Map<string, string | null>
}

export interface CategoryTotal {
  id: string | null
  name: string
  icon: string | null
  color: string | null
  amount: number
}

export interface PeriodTotals {
  income: number
  expenses: number
  /** income − expenses */
  left: number
}

export type HealthLevel = 'good' | 'attention' | 'alert' | 'unknown'
export type IndicatorStatus = 'ok' | 'bad' | 'unknown'

export interface HealthIndicator {
  key: 'savings' | 'reserve' | 'fixed'
  label: string
  value: number | null
  display: string
  target: string
  status: IndicatorStatus
}

export type NatureKey = 'essencial' | 'estilo_de_vida' | 'financeiro' | 'none'

/** Gasto médio mensal (3 meses) por natureza, e a renda média como base. */
export interface NatureSplit {
  base: number
  amounts: Record<NatureKey, number>
}

export interface MeuMes {
  isCurrentMonth: boolean
  current: PeriodTotals
  comparison: PeriodTotals & { label: string }
  average: { income: number; expenses: number; months: number }
  incomeByCategory: CategoryTotal[]
  expensesByCategory: CategoryTotal[]
  uncategorizedExpenses: number
  health: { level: HealthLevel; headline: string; indicators: HealthIndicator[] }
  /** null quando nenhuma categoria tem natureza (coluna ainda não preenchida). */
  natureSplit: NatureSplit | null
}

// ─── Metas aprovadas (dez/2026) ───────────────────────────────────────────────

export const SAVINGS_TARGET = 0.2
export const RESERVE_TARGET_MONTHS = 6
export const FIXED_MAX_SHARE = 0.5

// ─── Datas ────────────────────────────────────────────────────────────────────

const MONTH_NAMES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

export function monthName(month: number): string {
  return MONTH_NAMES[month - 1]
}

function pad(n: number) { return String(n).padStart(2, '0') }

export function addMonths(month: number, year: number, delta: number): { month: number; year: number } {
  const idx = year * 12 + (month - 1) + delta
  return { month: (idx % 12) + 1, year: Math.floor(idx / 12) }
}

export function daysInMonth(month: number, year: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function ym(month: number, year: number) { return `${year}-${pad(month)}` }

/** Primeiro dia do 3º mês antes do escolhido até o último dia do escolhido. */
export function meuMesDateRange(month: number, year: number): { from: string; to: string } {
  const start = addMonths(month, year, -3)
  const end = addMonths(month, year, 1)
  return { from: `${ym(start.month, start.year)}-01`, to: `${ym(end.month, end.year)}-01` }
}

/** Hoje no fuso de São Paulo (o servidor roda em UTC). */
export function todayInSaoPaulo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now)
}

// ─── Agregações ───────────────────────────────────────────────────────────────

function totals(txs: MeuMesTx[]): PeriodTotals {
  let income = 0
  let expenses = 0
  for (const t of txs) {
    if (t.type === 'income') income += Number(t.amount)
    else expenses += Number(t.amount)
  }
  return { income, expenses, left: income - expenses }
}

export function groupByParent(txs: MeuMesTx[], parents: Map<string, MeuMesCategory>): CategoryTotal[] {
  const agg = new Map<string, CategoryTotal>()
  for (const t of txs) {
    const cat = t.category
    const eff = cat?.parent_id ? parents.get(cat.parent_id) ?? cat : cat
    const key = eff?.id ?? '__none__'
    const cur = agg.get(key)
    if (cur) cur.amount += Number(t.amount)
    else agg.set(key, {
      id: eff?.id ?? null,
      name: eff?.name ?? 'Sem categoria',
      icon: eff?.icon ?? null,
      color: eff?.color ?? null,
      amount: Number(t.amount),
    })
  }
  return Array.from(agg.values()).sort((a, b) => b.amount - a.amount)
}

const MONTHLY_FACTOR: Record<AlertFrequency, number> = {
  daily: 30,
  weekly: 52 / 12,
  biweekly: 26 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  yearly: 1 / 12,
}

export function monthlyFixedBills(bills: FixedBill[]): number {
  return bills.reduce((sum, b) => sum + Number(b.amount ?? 0) * (MONTHLY_FACTOR[b.frequency] ?? 1), 0)
}

export function splitByNature(
  txs: MeuMesTx[],
  natures: Map<string, string | null>,
  months: number,
  base: number,
): NatureSplit | null {
  const amounts: Record<NatureKey, number> = { essencial: 0, estilo_de_vida: 0, financeiro: 0, none: 0 }
  let tagged = false
  for (const t of txs) {
    if (t.type !== 'expense') continue
    const cat = t.category
    // A natureza é da mãe; subcategoria herda.
    const raw = (cat?.parent_id ? natures.get(cat.parent_id) : null) ?? (cat ? natures.get(cat.id) : null) ?? null
    const key: NatureKey = raw === 'essencial' || raw === 'estilo_de_vida' || raw === 'financeiro' ? raw : 'none'
    if (key !== 'none') tagged = true
    amounts[key] += Number(t.amount)
  }
  if (!tagged || months === 0) return null
  for (const k of Object.keys(amounts) as NatureKey[]) amounts[k] /= months
  return { base, amounts }
}

// ─── Saúde ────────────────────────────────────────────────────────────────────

const pct = (v: number) => `${Math.round(v * 100)}%`
const months1 = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: v < 10 ? 1 : 0 })

export function computeHealth(avgIncome: number, avgExpenses: number, liquidBalance: number, fixedMonthly: number) {
  const savings = avgIncome > 0 ? (avgIncome - avgExpenses) / avgIncome : null
  const reserve = avgExpenses > 0 ? Math.max(liquidBalance, 0) / avgExpenses : null
  const fixed = avgIncome > 0 && fixedMonthly > 0 ? fixedMonthly / avgIncome : null

  const indicators: HealthIndicator[] = [
    {
      key: 'savings', label: 'Poupança', value: savings,
      display: savings == null ? '—' : pct(savings), target: `meta ${pct(SAVINGS_TARGET)}`,
      status: savings == null ? 'unknown' : savings >= SAVINGS_TARGET ? 'ok' : 'bad',
    },
    {
      key: 'reserve', label: 'Reserva', value: reserve,
      display: reserve == null ? '—' : `${months1(reserve)} ${reserve >= 0.95 && reserve < 1.05 ? 'mês' : 'meses'}`,
      target: `meta ${RESERVE_TARGET_MONTHS} meses`,
      status: reserve == null ? 'unknown' : reserve >= RESERVE_TARGET_MONTHS ? 'ok' : 'bad',
    },
    {
      key: 'fixed', label: 'Contas fixas', value: fixed,
      display: fixed == null ? '—' : pct(fixed), target: `até ${pct(FIXED_MAX_SHARE)} da renda`,
      status: fixed == null ? 'unknown' : fixed <= FIXED_MAX_SHARE ? 'ok' : 'bad',
    },
  ]

  // Quanto cada indicador está longe da meta (0 = na meta).
  const gap: Record<HealthIndicator['key'], number> = {
    savings: savings == null ? 0 : Math.max(0, (SAVINGS_TARGET - savings) / SAVINGS_TARGET),
    reserve: reserve == null ? 0 : Math.max(0, (RESERVE_TARGET_MONTHS - reserve) / RESERVE_TARGET_MONTHS),
    fixed: fixed == null ? 0 : Math.max(0, (fixed - FIXED_MAX_SHARE) / FIXED_MAX_SHARE),
  }
  const bad = indicators.filter(i => i.status === 'bad')
  const known = indicators.filter(i => i.status !== 'unknown')

  let level: HealthLevel
  if (known.length === 0) level = 'unknown'
  else if (bad.length === 0) level = 'good'
  else if (bad.length === 1) level = 'attention'
  else level = 'alert'

  let headline: string
  if (level === 'unknown') {
    headline = 'Lance alguns meses de receitas e despesas para ver sua saúde financeira.'
  } else if (level === 'good') {
    headline = 'Suas finanças estão saudáveis.'
  } else {
    const worst = bad.slice().sort((a, b) => gap[b.key] - gap[a.key])[0]
    if (worst.key === 'savings') {
      headline = savings! < 0
        ? 'Você gastou mais do que ganhou nos últimos 3 meses.'
        : `Você guardou ${pct(savings!)} da renda nos últimos 3 meses.`
    } else if (worst.key === 'reserve') {
      headline = `Sua reserva cobre ${worst.display} de gastos.`
    } else {
      headline = `As contas fixas levam ${pct(fixed!)} da sua renda.`
    }
  }

  return { level, headline, indicators }
}

// ─── Montagem ─────────────────────────────────────────────────────────────────

export function buildMeuMes(input: MeuMesInput): MeuMes {
  const { month, year, today, txs, parents } = input
  const sel = ym(month, year)
  const isCurrentMonth = today.slice(0, 7) === sel
  const todayDay = parseInt(today.slice(8, 10), 10)

  const prev = addMonths(month, year, -1)
  const prevKey = ym(prev.month, prev.year)

  // Mês atual: só até hoje, para comparar com o mesmo trecho do mês anterior.
  const inSelected = txs.filter(t => t.date.slice(0, 7) === sel && (!isCurrentMonth || t.date <= today))

  let comparisonTxs: MeuMesTx[]
  let comparisonLabel: string
  if (isCurrentMonth) {
    const cutoff = Math.min(todayDay, daysInMonth(prev.month, prev.year))
    const limit = `${prevKey}-${pad(cutoff)}`
    comparisonTxs = txs.filter(t => t.date.slice(0, 7) === prevKey && t.date <= limit)
    comparisonLabel = cutoff === 1 ? `1º de ${monthName(prev.month)}` : `1 a ${cutoff} de ${monthName(prev.month)}`
  } else {
    comparisonTxs = txs.filter(t => t.date.slice(0, 7) === prevKey)
    comparisonLabel = monthName(prev.month)
  }

  // Média dos 3 meses cheios anteriores; meses sem nenhum lançamento não contam.
  const prevKeys = [1, 2, 3].map(d => { const m = addMonths(month, year, -d); return ym(m.month, m.year) })
  const byMonth = prevKeys.map(k => txs.filter(t => t.date.slice(0, 7) === k))
  const filled = byMonth.filter(list => list.length > 0)
  const n = filled.length
  const sum = totals(filled.flat())
  const average = { income: n ? sum.income / n : 0, expenses: n ? sum.expenses / n : 0, months: n }

  const incomeTx = inSelected.filter(t => t.type === 'income')
  const expenseTx = inSelected.filter(t => t.type === 'expense')

  return {
    isCurrentMonth,
    current: totals(inSelected),
    comparison: { ...totals(comparisonTxs), label: comparisonLabel },
    average,
    incomeByCategory: groupByParent(incomeTx, parents),
    expensesByCategory: groupByParent(expenseTx, parents),
    uncategorizedExpenses: expenseTx.filter(t => !t.category).reduce((s, t) => s + Number(t.amount), 0),
    health: computeHealth(average.income, average.expenses, input.liquidBalance, monthlyFixedBills(input.fixedBills)),
    natureSplit: input.natures ? splitByNature(filled.flat(), input.natures, n, average.income) : null,
  }
}

/** Variação percentual de `before` para `now`; null quando não há base. */
export function changePct(now: number, before: number): number | null {
  if (before === 0) return null
  return (now - before) / Math.abs(before)
}
