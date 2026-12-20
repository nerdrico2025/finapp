/**
 * Monta as operações de opções (linhas de trade_operations) a partir das
 * movimentações do extrato da corretora, série por série.
 *
 * - Compra abre posição de titular; venda abre posição de lançador.
 * - Um movimento no sentido contrário encerra as posições abertas da série na
 *   ordem em que foram abertas (FIFO). Encerramento parcial divide a operação:
 *   a parte encerrada vira uma linha fechada e o resto segue aberto.
 * - O que sobra de um movimento depois de encerrar tudo abre posição nova no
 *   sentido dele (vendeu mais do que tinha = lançou).
 * - Vencimento encerra o que estiver aberto como "vencida"; exercício encerra
 *   como "exercida" (o preço da ação no exercício não vem no extrato).
 * - Taxas: as de entrada são rateadas pela quantidade; as de saída também.
 *   A linha encerrada leva entrada + saída, como no encerramento manual.
 *
 * O resultado de cada linha é calculado pela tela (calc.ts), igual às
 * operações cadastradas à mão.
 */

import type { OptionPosition, OptionStatus } from '@/types'

export interface BuildMove {
  key: string
  date: string
  kind: 'buy' | 'sell' | 'expiry' | 'exercise'
  optionType: 'call' | 'put' | null
  expirationDate: string | null
  premium: number | null
  quantity: number
  fees: number
}

export interface SeriesInfo {
  series: string
  ticker: string
  optionType: 'call' | 'put' | null
  expirationDate: string | null
  strike: number | null
}

export interface BuiltTrade {
  import_key: string
  ticker: string
  option_series: string
  option_type: 'call' | 'put'
  expiration_date: string | null
  strike: number | null
  position: OptionPosition
  entry_date: string
  quantity: number
  premium: number
  fees: number
  status: 'open' | 'closed'
  option_status: OptionStatus
  exit_date: string | null
  exit_price: number | null
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

interface Lot {
  key: string
  position: OptionPosition
  date: string
  quantity: number
  premium: number
  fees: number
  optionType: 'call' | 'put' | null
  expirationDate: string | null
}

/** Parte proporcional das taxas; o resto fica com o que sobra, para a soma bater. */
function share(fees: number, part: number, total: number) {
  const taken = part >= total ? fees : round2((fees * part) / total)
  return { taken, rest: round2(fees - taken) }
}

/** Movimentos em ordem: data, depois a ordem recebida (a do extrato). */
export function buildSeriesTrades(info: SeriesInfo, moves: BuildMove[]): { trades: BuiltTrade[]; warnings: string[] } {
  const ordered = moves.map((m, i) => ({ m, i })).sort((a, b) => a.m.date.localeCompare(b.m.date) || a.i - b.i).map(x => x.m)
  const lots: Lot[] = []
  const trades: BuiltTrade[] = []
  const warnings: string[] = []

  const optionTypeOf = (l: { optionType: 'call' | 'put' | null }) => l.optionType ?? info.optionType ?? 'call'
  const base = (lot: Lot) => ({
    ticker: info.ticker,
    option_series: info.series,
    option_type: optionTypeOf(lot),
    expiration_date: lot.expirationDate ?? info.expirationDate,
    strike: info.strike,
    position: lot.position,
    entry_date: lot.date,
    premium: lot.premium,
  })

  for (const m of ordered) {
    if (m.kind === 'buy' || m.kind === 'sell') {
      const dir: OptionPosition = m.kind === 'buy' ? 'holder' : 'writer'
      let left = m.quantity
      let moveFees = m.fees
      for (const lot of lots) {
        if (left <= 0) break
        if (lot.position === dir || lot.quantity <= 0) continue
        const q = Math.min(lot.quantity, left)
        const entry = share(lot.fees, q, lot.quantity)
        const exit = share(moveFees, q, left)
        trades.push({
          ...base(lot),
          import_key: `${lot.key}>${m.key}`,
          quantity: q,
          fees: round2(entry.taken + exit.taken),
          status: 'closed',
          option_status: 'closed',
          exit_date: m.date,
          exit_price: m.premium ?? 0,
        })
        lot.quantity -= q
        lot.fees = entry.rest
        left -= q
        moveFees = exit.rest
      }
      if (left > 0) {
        lots.push({
          key: m.key,
          position: dir,
          date: m.date,
          quantity: left,
          premium: m.premium ?? 0,
          fees: moveFees,
          optionType: m.optionType,
          expirationDate: m.expirationDate,
        })
      }
    } else {
      const status: OptionStatus = m.kind === 'expiry' ? 'expired' : 'exercised'
      // Vencimento leva tudo o que está aberto; exercício, a quantidade do movimento.
      let left = m.kind === 'expiry' ? Infinity : m.quantity
      let touched = false
      for (const lot of lots) {
        if (left <= 0) break
        if (lot.quantity <= 0) continue
        const q = Math.min(lot.quantity, left)
        const entry = share(lot.fees, q, lot.quantity)
        trades.push({
          ...base(lot),
          import_key: `${lot.key}>${m.key}`,
          quantity: q,
          fees: entry.taken,
          status: 'closed',
          option_status: status,
          exit_date: m.date,
          exit_price: null,
        })
        lot.quantity -= q
        lot.fees = entry.rest
        left -= q
        touched = true
      }
      if (!touched) warnings.push(`${info.series}: ${m.kind === 'expiry' ? 'vencimento' : 'exercício'} em ${m.date} sem posição aberta no app.`)
    }
  }

  for (const lot of lots) {
    if (lot.quantity <= 0) continue
    trades.push({
      ...base(lot),
      import_key: lot.key,
      quantity: lot.quantity,
      fees: lot.fees,
      status: 'open',
      option_status: 'open',
      exit_date: null,
      exit_price: null,
    })
  }
  return { trades, warnings }
}
