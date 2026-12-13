import { describe, it, expect } from 'vitest'
import { buildBudgetOverview, budgetDateRange, statusFor, suggestAmount } from './core'

const categories = [
  { id: 'casa', name: 'Moradia', icon: '🏠', color: null, parent_id: null, nature: 'essencial' },
  { id: 'luz', name: 'Luz', icon: null, color: null, parent_id: 'casa' },
  { id: 'lazer', name: 'Lazer', icon: null, color: null, parent_id: null, nature: 'estilo_de_vida' },
  { id: 'bar', name: 'Bares', icon: null, color: null, parent_id: 'lazer' },
  { id: 'mercado', name: 'Mercado', icon: null, color: null, parent_id: null, nature: 'essencial' },
]

describe('budgetDateRange', () => {
  it('pega os 3 meses cheios anteriores e o mês atual', () => {
    expect(budgetDateRange('2026-12-13')).toEqual({ from: '2026-09-01', to: '2027-01-01' })
    expect(budgetDateRange('2027-02-01')).toEqual({ from: '2026-11-01', to: '2027-03-01' })
  })
})

describe('statusFor / suggestAmount', () => {
  it('classifica dentro, perto e fora', () => {
    expect(statusFor(10, 100)).toBe('ok')
    expect(statusFor(80, 100)).toBe('attention')
    expect(statusFor(101, 100)).toBe('over')
  })
  it('arredonda a sugestão para cima em R$ 50', () => {
    expect(suggestAmount(401)).toBe(450)
    expect(suggestAmount(0)).toBe(0)
  })
})

describe('buildBudgetOverview', () => {
  const o = buildBudgetOverview({
    today: '2026-12-13',
    income: 10000,
    budgets: [
      { id: 'b1', category_id: 'casa', name: 'Moradia', amount: 3000 },
      { id: 'b2', category_id: 'lazer', name: 'Lazer', amount: 500 },
    ],
    categories,
    txs: [
      { type: 'expense', amount: 200, date: '2026-12-05', category_id: 'luz' },
      { type: 'expense', amount: 600, date: '2026-12-10', category_id: 'bar' },
      { type: 'expense', amount: 900, date: '2026-11-10', category_id: 'bar' },
      { type: 'expense', amount: 300, date: '2026-10-10', category_id: 'mercado' },
      { type: 'expense', amount: 100, date: '2026-12-02', category_id: 'mercado' },
      { type: 'expense', amount: 999, date: '2026-12-20', category_id: null },
      { type: 'income', amount: 30000, date: '2026-11-05', category_id: null },
      { type: 'income', amount: 5000, date: '2026-12-05', category_id: null },
    ],
  })

  it('soma subcategorias no orçamento da mãe', () => {
    const casa = o.rows.find(r => r.id === 'b1')!
    expect(casa.spentMonth).toBe(200)
    expect(casa.shareOfIncome).toBeCloseTo(0.3)
    expect(casa.nature).toBe('essencial')
  })

  it('marca fora do orçamento e média acima do orçado', () => {
    const lazer = o.rows.find(r => r.id === 'b2')!
    expect(lazer.status).toBe('over')
    expect(lazer.avg3).toBe(300)
    expect(lazer.avgAbove).toBe(false)
  })

  it('totais e sobra da receita', () => {
    expect(o.totalBudget).toBe(3500)
    expect(o.unplanned).toBe(6500)
    expect(o.avgIncome3).toBe(10000)
  })

  it('lista gastos sem orçamento com sugestão', () => {
    const mercado = o.unbudgeted.find(r => r.category_id === 'mercado')!
    expect(mercado.spentMonth).toBe(100)
    expect(mercado.avg3).toBe(100)
    expect(mercado.suggested).toBe(100)
    // lançamento sem categoria do mês atual (dia 20 ainda no mês) entra
    expect(o.unbudgeted.find(r => r.category_id === null)?.spentMonth).toBe(999)
  })

  it('agrupa por natureza', () => {
    expect(o.groups.map(g => g.nature)).toEqual(['essencial', 'estilo_de_vida'])
  })
})
