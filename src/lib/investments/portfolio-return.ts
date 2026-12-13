/**
 * Rentabilidade da carteira inteira (caixa + ações + opções), mês a mês, a
 * partir do sumário do extrato da corretora. Não precisa do preço de compra
 * de cada ativo:
 *
 *   ganho = total no fim − total no início − (aportes − retiradas)
 *   %     = ganho ÷ (total no início + aportes)
 *
 * Aportes e retiradas são os Pix/TED entre contas próprias do período. O
 * acumulado encadeia os meses: (1 + r1) × (1 + r2) × … − 1.
 */

export interface StatementPeriod {
  accountId: string
  /** Fim do período (yyyy-mm-dd). */
  referenceDate: string
  startTotal: number
  endTotal: number
  netFlows: number
  inflows: number
}

export interface MonthReturn {
  referenceDate: string
  startTotal: number
  endTotal: number
  netFlows: number
  gain: number
  /** Fração (0,1 = 10%). Nulo quando não há base (início 0 e sem aporte). */
  pct: number | null
}

export interface PortfolioReturn {
  months: MonthReturn[]
  totalGain: number
  /** Fração acumulada encadeada; nulo sem nenhum mês com base. */
  totalPct: number | null
}

const round = (n: number) => Math.round(n * 100) / 100

export function computePortfolioReturn(periods: StatementPeriod[]): PortfolioReturn {
  const byMonth = new Map<string, { startTotal: number; endTotal: number; netFlows: number; inflows: number }>()
  for (const p of periods) {
    const m = byMonth.get(p.referenceDate) ?? { startTotal: 0, endTotal: 0, netFlows: 0, inflows: 0 }
    m.startTotal += p.startTotal
    m.endTotal += p.endTotal
    m.netFlows += p.netFlows
    m.inflows += p.inflows
    byMonth.set(p.referenceDate, m)
  }

  const months: MonthReturn[] = Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([referenceDate, m]) => {
      const gain = round(m.endTotal - m.startTotal - m.netFlows)
      const base = m.startTotal + m.inflows
      return {
        referenceDate,
        startTotal: round(m.startTotal),
        endTotal: round(m.endTotal),
        netFlows: round(m.netFlows),
        gain,
        pct: base > 0 ? gain / base : null,
      }
    })

  const withPct = months.filter(m => m.pct !== null)
  return {
    months,
    totalGain: round(months.reduce((s, m) => s + m.gain, 0)),
    totalPct: withPct.length ? withPct.reduce((acc, m) => acc * (1 + m.pct!), 1) - 1 : null,
  }
}
