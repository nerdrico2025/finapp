/**
 * Parcelamentos: compras parceladas do cartão (montadas a partir das
 * transações importadas) e parcelamentos cadastrados à mão (financiamento,
 * consórcio, empréstimo, dívidas). Funções puras, sem Supabase, para testar.
 *
 * Cartão: cada parcela importada carrega "k/n" na descrição — "Fleury (1/2)"
 * (BTG), "LOJA PARC 03/10", "Loja - Parcela 3/10" e, só em conta de cartão,
 * "LOJA 03/10". As parcelas da mesma compra são agrupadas por conta +
 * descrição sem o "k/n" + n + mês da 1ª parcela + valor parecido.
 */

export type InstallmentKind = 'card' | 'purchase' | 'financing' | 'consortium' | 'loan' | 'debt' | 'other'
export type ManualKind = Exclude<InstallmentKind, 'card'>

export const KIND_LABEL: Record<InstallmentKind, string> = {
  card: 'Cartão de crédito',
  purchase: 'Compras (crediário, boleto, carnê)',
  financing: 'Financiamento',
  consortium: 'Consórcio / carta de crédito',
  loan: 'Empréstimo',
  debt: 'Dívida / parcelamento de imposto',
  other: 'Outros',
}

/**
 * Dois grandes grupos no painel: compras parceladas (cartão e crediário)
 * e dívidas de longo prazo (financiamento, consórcio, empréstimo, dívida).
 */
export type DebtGroup = 'purchases' | 'debts'
export const DEBT_GROUPS: DebtGroup[] = ['purchases', 'debts']
export const GROUP_OF: Record<InstallmentKind, DebtGroup> = {
  card: 'purchases', purchase: 'purchases',
  financing: 'debts', consortium: 'debts', loan: 'debts', debt: 'debts', other: 'debts',
}
export const GROUP_LABEL: Record<DebtGroup, string> = {
  purchases: 'Compras',
  debts: 'Financiamentos e dívidas',
}

export type GroupTotals = Record<DebtGroup, number>
const zeroGroups = (): GroupTotals => ({ purchases: 0, debts: 0 })

/** Ordem dos grupos na tela. */
export const KIND_ORDER: InstallmentKind[] = ['card', 'purchase', 'financing', 'consortium', 'loan', 'debt', 'other']

export interface ParsedInstallment {
  k: number
  n: number
  /** Descrição sem o "k/n". */
  base: string
}

const PAREN_RE = /\(\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*\)\s*$/
const PARC_RE = /\bparc(?:ela)?\.?\s*(\d{1,3})\s*(?:\/|\bde\b)\s*(\d{1,3})\b/i
const BARE_RE = /(?:^|[\s-])(\d{1,2})\s*\/\s*(\d{1,2})\s*$/

function cleanBase(s: string): string {
  return s.replace(/[\s\-–:]+$/g, '').replace(/^[\s\-–:]+/g, '').replace(/\s+/g, ' ').trim()
}

/**
 * Lê "k/n" de uma descrição. `allowBare` aceita "LOJA 03/10" sem "PARC" nem
 * parênteses — só use em conta de cartão, onde a descrição não traz datas.
 */
export function parseInstallment(description: string | null | undefined, allowBare = false): ParsedInstallment | null {
  if (!description) return null
  const tries: { re: RegExp; maxN: number }[] = [
    { re: PAREN_RE, maxN: 420 },
    { re: PARC_RE, maxN: 420 },
  ]
  if (allowBare) tries.push({ re: BARE_RE, maxN: 48 })
  for (const { re, maxN } of tries) {
    const m = description.match(re)
    if (!m) continue
    const k = Number(m[1])
    const n = Number(m[2])
    if (!(k >= 1 && n >= 2 && k <= n && n <= maxN)) continue
    const base = cleanBase(description.slice(0, m.index) + ' ' + description.slice((m.index ?? 0) + m[0].length))
    return { k, n, base: base || description.trim() }
  }
  return null
}

export function normalizeText(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

// ─── Datas (ISO yyyy-mm-dd, sem fuso) ─────────────────────────────────────────

function ymd(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return { y, m, d }
}

export function monthIndex(iso: string): number {
  const { y, m } = ymd(iso)
  return y * 12 + (m - 1)
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7)
}

export function addMonths(iso: string, months: number): string {
  const { y, m, d } = ymd(iso)
  const idx = y * 12 + (m - 1) + months
  const ny = Math.floor(idx / 12)
  const nm = idx - ny * 12 + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  const nd = Math.min(d, last)
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`
}

// ─── Resultado comum ──────────────────────────────────────────────────────────

export interface InstallmentPlanSummary {
  id: string
  source: 'card' | 'manual'
  kind: InstallmentKind
  name: string
  accountName: string | null
  installmentAmount: number
  total: number
  paid: number
  remaining: number
  remainingAmount: number
  /** Data (cartão: mês) da próxima parcela; null se quitado. */
  nextDue: string | null
  /** Data (cartão: mês) da última parcela. */
  lastDue: string
  /** Manual: saldo devedor informado pelo banco. */
  outstandingBalance: number | null
  balanceAsOf: string | null
  contemplated: boolean
  creditValue: number | null
  /** Manual: despesas do extrato que parecem parcelas e aguardam confirmação. */
  suggested: number
  /** Todas as parcelas, da 1ª à última. */
  installments: InstallmentItem[]
}

/**
 * paid = paga (manual: confirmada; cartão: já lançada na fatura)
 * suggested = achamos no extrato, falta você confirmar
 * overdue = venceu e não está paga
 * pending = ainda vai vencer
 */
export type InstallmentStatus = 'paid' | 'suggested' | 'overdue' | 'pending'

export interface InstallmentItem {
  number: number
  /** Vencimento (cartão: data do lançamento, ou estimada). */
  dueDate: string
  amount: number
  status: InstallmentStatus
  paidAt: string | null
  /** Paga: transação vinculada. Sugerida: transação encontrada. */
  transaction: MatchTx | null
}

// ─── Cartão ───────────────────────────────────────────────────────────────────

export interface CardTx {
  id: string
  date: string
  amount: number
  description: string | null
  account_id: string
  account_name: string | null
  account_type: string | null
}

interface Cluster {
  key: string
  start: number
  amount: number
  byK: Map<number, CardTx & { base: string }>
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, 0.05 * Math.max(a, b))

export function buildCardPlans(txs: CardTx[]): InstallmentPlanSummary[] {
  const clusters: (Cluster & { n: number; accountId: string })[] = []
  const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date))
  for (const tx of sorted) {
    if (!(tx.amount < 0)) continue
    const p = parseInstallment(tx.description, tx.account_type === 'credit_card')
    if (!p) continue
    const amount = Math.abs(tx.amount)
    const key = `${tx.account_id}|${normalizeText(p.base)}|${p.n}`
    const start = monthIndex(tx.date) - (p.k - 1)
    let c = clusters.find(c => c.key === key && Math.abs(c.start - start) <= 1 && close(c.amount, amount) && !c.byK.has(p.k))
    if (!c) {
      // Mesma parcela repetida (reimportação com id diferente): ignora.
      const dup = clusters.find(c => c.key === key && Math.abs(c.start - start) <= 1 && close(c.amount, amount) && c.byK.has(p.k))
      if (dup) continue
      c = { key, start, amount, byK: new Map(), n: p.n, accountId: tx.account_id }
      clusters.push(c)
    }
    c.byK.set(p.k, { ...tx, base: p.base })
  }

  return clusters.map(c => {
    const maxK = Math.max(...Array.from(c.byK.keys()))
    const latest = c.byK.get(maxK)!
    const amount = Math.abs(latest.amount)
    const remaining = c.n - maxK
    return {
      id: `card:${c.key}:${c.start}`,
      source: 'card' as const,
      kind: 'card' as const,
      name: latest.base,
      accountName: latest.account_name,
      installmentAmount: amount,
      total: c.n,
      paid: maxK,
      remaining,
      remainingAmount: round2(remaining * amount),
      nextDue: remaining > 0 ? addMonths(latest.date, 1) : null,
      lastDue: addMonths(latest.date, remaining),
      outstandingBalance: null,
      balanceAsOf: null,
      contemplated: false,
      creditValue: null,
      suggested: 0,
      installments: Array.from({ length: c.n }, (_, i): InstallmentItem => {
        const k = i + 1
        const tx = c.byK.get(k)
        const posted = k <= maxK
        return {
          number: k,
          dueDate: tx ? tx.date : addMonths(latest.date, k - maxK),
          amount: tx ? Math.abs(tx.amount) : amount,
          status: posted ? 'paid' : 'pending',
          paidAt: tx ? tx.date : null,
          transaction: tx ? { id: tx.id, date: tx.date, amount: tx.amount, description: tx.description } : null,
        }
      }),
    }
  })
}

// ─── Cadastro manual ──────────────────────────────────────────────────────────

export interface ManualPlanRow {
  id: string
  name: string
  kind: ManualKind
  installment_amount: number
  total_installments: number
  /** Legado: só usado se installment_payments ainda não existir. */
  paid_installments: number
  paid_through: string
  first_due_date: string
  match_text: string | null
  outstanding_balance: number | null
  balance_as_of: string | null
  contemplated: boolean
  credit_value: number | null
  notes: string | null
  ignored_transaction_ids?: string[] | null
}

export interface PaymentRow {
  plan_id: string
  number: number
  paid_at: string
  amount: number | null
  transaction_id: string | null
}

export interface MatchTx {
  id: string
  date: string
  amount: number
  description: string | null
}

export function dueDateOf(plan: Pick<ManualPlanRow, 'first_due_date'>, number: number): string {
  return addMonths(plan.first_due_date, number - 1)
}

/** Texto procurado no extrato: "Como aparece no extrato" ou, sem ele, o nome. */
export function matchNeedle(plan: Pick<ManualPlanRow, 'match_text' | 'name'>): string {
  const needle = normalizeText(plan.match_text?.trim() || plan.name || '')
  return needle.length >= 3 ? needle : ''
}

/** Janela de datas em que uma despesa pode ser parcela do plano. */
export function matchWindow(plan: Pick<ManualPlanRow, 'first_due_date' | 'total_installments'>): { from: string; to: string } {
  return {
    from: addMonths(plan.first_due_date, -1),
    to: addMonths(plan.first_due_date, plan.total_installments + 2),
  }
}

/** Despesas do extrato que parecem parcela do plano (texto e valor ±15%). */
export function matchCandidates(plan: ManualPlanRow, txs: MatchTx[], linkedTxIds: Set<string> = new Set()): MatchTx[] {
  const needle = matchNeedle(plan)
  if (!needle) return []
  const target = Number(plan.installment_amount)
  const ignored = new Set(plan.ignored_transaction_ids ?? [])
  const { from, to } = matchWindow(plan)
  return txs
    .filter(t =>
      t.amount < 0 &&
      !linkedTxIds.has(t.id) &&
      !ignored.has(t.id) &&
      t.date >= from && t.date <= to &&
      normalizeText(t.description ?? '').includes(needle) &&
      Math.abs(Math.abs(t.amount) - target) <= 0.15 * target,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

/**
 * Liga cada despesa candidata à parcela pendente com vencimento mais
 * próximo (no empate, a de número menor). Retorna número → transação.
 */
export function assignSuggestions(plan: ManualPlanRow, pending: number[], candidates: MatchTx[]): Map<number, MatchTx> {
  const free = new Set(pending)
  const out = new Map<number, MatchTx>()
  for (const tx of candidates) {
    if (free.size === 0) break
    const txMonth = monthIndex(tx.date)
    let best: number | null = null
    let bestDist = Infinity
    for (const n of Array.from(free).sort((a, b) => a - b)) {
      const dist = Math.abs(monthIndex(dueDateOf(plan, n)) - txMonth)
      if (dist < bestDist) { best = n; bestDist = dist }
    }
    if (best == null) break
    free.delete(best)
    out.set(best, tx)
  }
  return out
}

/**
 * Monta um plano manual. `payments` = parcelas confirmadas (null se a tabela
 * installment_payments ainda não existe: usa paid_installments como 1..N).
 * `txs` = despesas que podem ser parcelas; as que ainda não estão ligadas a
 * nenhuma parcela viram sugestões. `linkedTxIds` = transações já usadas por
 * qualquer parcelamento.
 */
export function buildManualPlan(
  plan: ManualPlanRow,
  payments: PaymentRow[] | null,
  txs: MatchTx[],
  today: string,
  linkedTxIds: Set<string> = new Set(),
): InstallmentPlanSummary {
  const total = plan.total_installments
  const amount = Number(plan.installment_amount)
  const txById = new Map(txs.map(t => [t.id, t]))

  const paidByNumber = new Map<number, PaymentRow>()
  if (payments) {
    for (const p of payments) if (p.plan_id === plan.id && p.number >= 1 && p.number <= total) paidByNumber.set(p.number, p)
  } else {
    for (let n = 1; n <= Math.min(total, plan.paid_installments); n++) {
      paidByNumber.set(n, { plan_id: plan.id, number: n, paid_at: dueDateOf(plan, n), amount, transaction_id: null })
    }
  }

  const pending: number[] = []
  for (let n = 1; n <= total; n++) if (!paidByNumber.has(n)) pending.push(n)
  const suggestions = payments ? assignSuggestions(plan, pending, matchCandidates(plan, txs, linkedTxIds)) : new Map<number, MatchTx>()

  const installments: InstallmentItem[] = []
  for (let n = 1; n <= total; n++) {
    const dueDate = dueDateOf(plan, n)
    const pay = paidByNumber.get(n)
    if (pay) {
      installments.push({
        number: n, dueDate, amount: pay.amount != null ? Number(pay.amount) : amount,
        status: 'paid', paidAt: pay.paid_at,
        transaction: pay.transaction_id ? txById.get(pay.transaction_id) ?? null : null,
      })
      continue
    }
    const sug = suggestions.get(n)
    installments.push({
      number: n, dueDate, amount,
      status: sug ? 'suggested' : dueDate < today ? 'overdue' : 'pending',
      paidAt: null,
      transaction: sug ?? null,
    })
  }

  const paid = paidByNumber.size
  const remaining = total - paid
  const firstOpen = installments.find(i => i.status !== 'paid')
  return {
    id: plan.id,
    source: 'manual',
    kind: plan.kind,
    name: plan.name,
    accountName: null,
    installmentAmount: amount,
    total,
    paid,
    remaining,
    remainingAmount: round2(remaining * amount),
    nextDue: firstOpen ? firstOpen.dueDate : null,
    lastDue: dueDateOf(plan, total),
    outstandingBalance: plan.outstanding_balance != null ? Number(plan.outstanding_balance) : null,
    balanceAsOf: plan.balance_as_of,
    contemplated: plan.contemplated,
    creditValue: plan.credit_value != null ? Number(plan.credit_value) : null,
    suggested: suggestions.size,
    installments,
  }
}

// ─── Resumo e próximas parcelas ───────────────────────────────────────────────

export interface UpcomingInstallment {
  planId: string
  name: string
  kind: InstallmentKind
  number: number
  total: number
  date: string
  amount: number
  /** Venceu antes do mês atual e ainda não aparece como paga. */
  overdue: boolean
}

export interface UpcomingMonth {
  month: string // yyyy-mm
  total: number
  byGroup: GroupTotals
  items: UpcomingInstallment[]
}

export function upcomingByMonth(plans: InstallmentPlanSummary[], today: string, months = 6): UpcomingMonth[] {
  const current = monthIndex(today)
  const buckets = new Map<number, UpcomingInstallment[]>()
  for (let i = 0; i < months; i++) buckets.set(current + i, [])
  for (const p of plans) {
    for (const it of p.installments) {
      if (it.status === 'paid') continue
      const idx = monthIndex(it.dueDate)
      if (idx >= current + months) break
      const bucket = buckets.get(Math.max(idx, current))!
      bucket.push({
        planId: p.id, name: p.name, kind: p.kind,
        number: it.number, total: p.total,
        date: it.dueDate, amount: it.amount, overdue: idx < current,
      })
    }
  }
  return Array.from(buckets.entries()).map(([idx, items]) => {
    const y = Math.floor(idx / 12)
    const m = idx - y * 12 + 1
    items.sort((a, b) => b.amount - a.amount)
    const byGroup = zeroGroups()
    for (const i of items) byGroup[GROUP_OF[i.kind]] += i.amount
    byGroup.purchases = round2(byGroup.purchases)
    byGroup.debts = round2(byGroup.debts)
    return { month: `${y}-${String(m).padStart(2, '0')}`, total: round2(items.reduce((s, i) => s + i.amount, 0)), byGroup, items }
  })
}

export interface InstallmentsOverview {
  active: InstallmentPlanSummary[]
  /** Quitados com última parcela nos últimos 6 meses. */
  recentlyFinished: InstallmentPlanSummary[]
  totalRemaining: number
  nextMonthTotal: number
  /** Falta pagar por grupo. */
  remainingByGroup: GroupTotals
  /** Parcelamentos em aberto por grupo. */
  countByGroup: GroupTotals
  upcoming: UpcomingMonth[]
}

export function buildOverview(plans: InstallmentPlanSummary[], today: string): InstallmentsOverview {
  const current = monthIndex(today)
  const active = plans
    .filter(p => p.remaining > 0)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.remainingAmount - a.remainingAmount)
  const recentlyFinished = plans
    .filter(p => p.remaining <= 0 && monthIndex(p.lastDue) >= current - 6)
    .sort((a, b) => b.lastDue.localeCompare(a.lastDue))
  const upcoming = upcomingByMonth(active, today, 6)
  const remainingByGroup = zeroGroups()
  const countByGroup = zeroGroups()
  for (const p of active) {
    remainingByGroup[GROUP_OF[p.kind]] += p.remainingAmount
    countByGroup[GROUP_OF[p.kind]] += 1
  }
  remainingByGroup.purchases = round2(remainingByGroup.purchases)
  remainingByGroup.debts = round2(remainingByGroup.debts)
  return {
    remainingByGroup,
    countByGroup,
    active,
    recentlyFinished,
    totalRemaining: round2(active.reduce((s, p) => s + p.remainingAmount, 0)),
    nextMonthTotal: upcoming[1]?.total ?? 0,
    upcoming,
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}
