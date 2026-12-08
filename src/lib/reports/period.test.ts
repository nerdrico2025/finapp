import { describe, it, expect } from 'vitest'
import { parsePeriodKey, resolvePeriod } from './period'

const today = { month: 12, year: 2026 }

describe('resolvePeriod', () => {
  it('mês escolhido', () => {
    expect(resolvePeriod('mes', 10, 2026, today)).toMatchObject({
      from: '2026-10-01', to: '2026-11-01', months: 1, label: 'Outubro de 2026',
    })
  })

  it('12 meses cruza o ano e termina no mês atual', () => {
    expect(resolvePeriod('12m', 10, 2026, today)).toMatchObject({
      from: '2026-01-01', to: '2027-01-01', months: 12, label: 'jan a dez de 2026',
    })
    expect(resolvePeriod('3m', 1, 2027, { month: 2, year: 2027 })).toMatchObject({
      from: '2026-12-01', to: '2027-03-01', months: 3, label: 'dez/2026 a fev/2027',
    })
  })

  it('este ano vai de janeiro até o mês atual', () => {
    expect(resolvePeriod('ano', 1, 2026, { month: 4, year: 2026 })).toMatchObject({
      from: '2026-01-01', to: '2026-05-01', months: 4,
    })
  })

  it('chave desconhecida vira mês', () => {
    expect(parsePeriodKey('x')).toBe('mes')
    expect(parsePeriodKey('6m')).toBe('6m')
  })
})
