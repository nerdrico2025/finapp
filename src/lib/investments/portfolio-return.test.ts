import { describe, it, expect } from 'vitest'
import { computePortfolioReturn } from './portfolio-return'

// Números dos extratos da Necton de outubro e novembro de 2026.
const OUT = { accountId: 'necton', referenceDate: '2026-10-31', startTotal: 0, endTotal: 11630.64, netFlows: 12600, inflows: 12600 }
const NOV = { accountId: 'necton', referenceDate: '2026-11-30', startTotal: 11630.64, endTotal: 12097.22, netFlows: -2250, inflows: 0 }

describe('computePortfolioReturn', () => {
  it('ganho do mês desconta aportes e retiradas', () => {
    const r = computePortfolioReturn([NOV, OUT])
    expect(r.months.map(m => m.referenceDate)).toEqual(['2026-10-31', '2026-11-30'])
    expect(r.months[0].gain).toBe(-969.36)
    expect(r.months[0].pct).toBeCloseTo(-969.36 / 12600, 6)
    expect(r.months[1].gain).toBe(2716.58)
    expect(r.months[1].pct).toBeCloseTo(2716.58 / 11630.64, 6)
    expect(r.totalGain).toBe(1747.22)
    expect(r.totalPct).toBeCloseTo((1 - 969.36 / 12600) * (1 + 2716.58 / 11630.64) - 1, 6)
  })

  it('soma as contas no mesmo mês', () => {
    const r = computePortfolioReturn([NOV, { ...NOV, accountId: 'xp', startTotal: 1000, endTotal: 1100, netFlows: 0 }])
    expect(r.months).toHaveLength(1)
    expect(r.months[0].gain).toBe(2816.58)
  })

  it('mês sem base não tem % e não entra no acumulado', () => {
    const r = computePortfolioReturn([{ ...OUT, endTotal: 0, netFlows: 0, inflows: 0 }])
    expect(r.months[0].pct).toBeNull()
    expect(r.totalPct).toBeNull()
  })
})
