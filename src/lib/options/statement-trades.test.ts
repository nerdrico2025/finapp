import { describe, it, expect } from 'vitest'
import { buildSeriesTrades, type BuildMove, type SeriesInfo } from './statement-trades'
import { computeOption } from './calc'

const info = (series: string, optionType: 'call' | 'put' = 'call'): SeriesInfo => ({
  series, ticker: series.slice(0, 4) + '3', optionType, expirationDate: '2026-12-18', strike: null,
})
let n = 0
const mv = (date: string, kind: BuildMove['kind'], quantity: number, premium: number | null, fees: number): BuildMove => ({
  key: `k${++n}`, date, kind, optionType: null, expirationDate: null, premium, quantity, fees,
})
const resultOf = (t: ReturnType<typeof buildSeriesTrades>['trades'][number]) => computeOption({
  optionType: t.option_type, position: t.position, quantity: t.quantity, strike: t.strike, premium: t.premium,
  fees: t.fees, status: t.option_status, exitPremium: t.exit_price, currentPremium: null, underlyingPriceAtExercise: null,
}).result!

describe('buildSeriesTrades', () => {
  it('compra e duas vendas parciais: duas operações encerradas, lucro = dinheiro que voltou − que saiu', () => {
    // ALOSL292: comprou 1000 a 0,32 (pagou 324,67); vendeu 500 a 0,63 (recebeu 309,75) e 500 a 0,76 (375,21).
    const { trades } = buildSeriesTrades(info('ALOSL292'), [
      mv('2026-10-30', 'buy', 1000, 0.32, 4.67),
      mv('2026-11-19', 'sell', 500, 0.63, 5.25),
      mv('2026-11-25', 'sell', 500, 0.76, 4.79),
    ])
    expect(trades).toHaveLength(2)
    expect(trades.every(t => t.status === 'closed' && t.position === 'holder')).toBe(true)
    expect(trades.map(t => t.quantity)).toEqual([500, 500])
    const total = trades.reduce((s, t) => s + resultOf(t), 0)
    expect(total).toBeCloseTo(309.75 + 375.21 - 324.67, 2) // +360,29
    expect(trades.reduce((s, t) => s + t.fees, 0)).toBeCloseTo(4.67 + 5.25 + 4.79, 2)
  })

  it('venda parcial deixa o resto aberto, com a taxa de entrada restante', () => {
    const { trades } = buildSeriesTrades(info('VAMOE301'), [
      mv('2026-11-04', 'buy', 2000, 0.38, 5.81),
      mv('2026-11-26', 'sell', 1000, 0.54, 9.31),
    ])
    expect(trades.map(t => [t.status, t.quantity, t.fees])).toEqual([
      ['closed', 1000, 2.91 + 9.31],
      ['open', 1000, 2.9],
    ])
    expect(trades[1].import_key).toBe(trades[0].import_key.split('>')[0])
  })

  it('lançamento (venda primeiro) encerrado por recompra', () => {
    const { trades } = buildSeriesTrades(info('WEGEX48', 'put'), [
      mv('2026-11-05', 'sell', 100, 1.11, 4.95),
      mv('2026-11-19', 'buy', 100, 0.64, 4.88),
    ])
    expect(trades).toHaveLength(1)
    expect(trades[0].position).toBe('writer')
    expect(resultOf(trades[0])).toBeCloseTo(106.05 - 68.88, 2)
  })

  it('vencimento encerra tudo o que estava aberto como vencida', () => {
    const { trades, warnings } = buildSeriesTrades(info('BOVAJ173W5'), [
      mv('2026-10-28', 'buy', 1, 0.43, 4.82),
      mv('2026-10-30', 'expiry', 1, null, 0),
    ])
    expect(warnings).toEqual([])
    expect(trades.map(t => [t.status, t.option_status])).toEqual([['closed', 'expired']])
    expect(resultOf(trades[0])).toBeCloseTo(-5.25, 2)
  })

  it('vender mais do que tinha: encerra a compra e lança o resto', () => {
    const { trades } = buildSeriesTrades(info('CEABS107', 'put'), [
      mv('2026-12-01', 'buy', 300, 2, 3),
      mv('2026-12-07', 'sell', 1000, 2.5, 10),
    ])
    expect(trades.map(t => [t.status, t.position, t.quantity, t.fees])).toEqual([
      ['closed', 'holder', 300, 3 + 3],
      ['open', 'writer', 700, 7],
    ])
  })

  it('vencimento sem posição no app vira aviso', () => {
    const { trades, warnings } = buildSeriesTrades(info('XPTOA10'), [mv('2026-12-11', 'expiry', 200, null, 0)])
    expect(trades).toEqual([])
    expect(warnings[0]).toMatch(/XPTOA10/)
  })
})
