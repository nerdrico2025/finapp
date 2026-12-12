/**
 * Período dos Relatórios: um mês (navegável) ou um intervalo que termina no
 * mês atual. `to` é exclusivo (primeiro dia do mês seguinte).
 */

export type PeriodKey = 'mes' | '3m' | '6m' | '12m' | 'ano'

export const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: 'mes', label: 'Mês' },
  { key: '3m', label: '3 meses' },
  { key: '6m', label: '6 meses' },
  { key: '12m', label: '12 meses' },
  { key: 'ano', label: 'Este ano' },
]

const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]
const SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

export interface ReportPeriod {
  key: PeriodKey
  from: string
  to: string
  /** Quantos meses o intervalo cobre. */
  months: number
  /** Último mês do intervalo. */
  end: { month: number; year: number }
  label: string
}

const pad = (n: number) => String(n).padStart(2, '0')

function shift(month: number, year: number, delta: number) {
  const idx = year * 12 + (month - 1) + delta
  return { month: (idx % 12) + 1, year: Math.floor(idx / 12) }
}

export function parsePeriodKey(v: string | undefined): PeriodKey {
  return (PERIOD_OPTIONS.some(o => o.key === v) ? v : 'mes') as PeriodKey
}

/**
 * @param month/year mês escolhido (só vale para 'mes')
 * @param today mês atual
 */
export function resolvePeriod(
  key: PeriodKey,
  month: number,
  year: number,
  today: { month: number; year: number },
): ReportPeriod {
  let start: { month: number; year: number }
  let end: { month: number; year: number }
  if (key === 'mes') {
    start = end = { month, year }
  } else if (key === 'ano') {
    start = { month: 1, year: today.year }
    end = today
  } else {
    const n = key === '3m' ? 3 : key === '6m' ? 6 : 12
    end = today
    start = shift(today.month, today.year, -(n - 1))
  }
  const after = shift(end.month, end.year, 1)
  const months = (end.year - start.year) * 12 + (end.month - start.month) + 1

  const label = key === 'mes'
    ? `${MONTHS[month - 1].charAt(0).toUpperCase()}${MONTHS[month - 1].slice(1)} de ${year}`
    : start.year === end.year
      ? `${SHORT[start.month - 1]} a ${SHORT[end.month - 1]} de ${end.year}`
      : `${SHORT[start.month - 1]}/${start.year} a ${SHORT[end.month - 1]}/${end.year}`

  return {
    key,
    from: `${start.year}-${pad(start.month)}-01`,
    to: `${after.year}-${pad(after.month)}-01`,
    months,
    end,
    label,
  }
}
