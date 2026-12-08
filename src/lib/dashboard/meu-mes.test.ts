import { describe, it, expect } from 'vitest'
import {
  addMonths, buildMeuMes, changePct, computeHealth, meuMesDateRange,
  monthlyFixedBills, splitByNature, todayInSaoPaulo, type MeuMesCategory, type MeuMesTx,
} from './meu-mes'

const moradia: MeuMesCategory = { id: 'moradia', name: 'Moradia', icon: null, color: '#111', parent_id: null }
const aluguel: MeuMesCategory = { id: 'aluguel', name: 'Aluguel', icon: null, color: null, parent_id: 'moradia' }
const salario: MeuMesCategory = { id: 'sal', name: 'Salário', icon: null, color: null, parent_id: null }
const parents = new Map([[moradia.id, moradia]])

const inc = (date: string, amount: number, category: MeuMesCategory | null = salario): MeuMesTx => ({ type: 'income', amount, date, category })
const exp = (date: string, amount: number, category: MeuMesCategory | null = aluguel): MeuMesTx => ({ type: 'expense', amount, date, category })

const base = { parents, liquidBalance: 0, fixedBills: [] }

describe('datas', () => {
  it('addMonths cruza o ano', () => {
    expect(addMonths(1, 2026, -1)).toEqual({ month: 12, year: 2025 })
    expect(addMonths(12, 2026, 1)).toEqual({ month: 1, year: 2027 })
    expect(addMonths(2, 2026, -3)).toEqual({ month: 11, year: 2025 })
  })

  it('meuMesDateRange cobre os 3 meses anteriores e o escolhido', () => {
    expect(meuMesDateRange(12, 2026)).toEqual({ from: '2026-09-01', to: '2027-01-01' })
  })

  it('todayInSaoPaulo usa o fuso de São Paulo', () => {
    // 02:00 UTC de 8/12 ainda é 7/12 em São Paulo
    expect(todayInSaoPaulo(new Date('2026-12-08T02:00:00Z'))).toBe('2026-12-07')
  })
})

describe('buildMeuMes', () => {
  it('no mês atual compara com o mesmo trecho do mês anterior', () => {
    const r = buildMeuMes({
      ...base, month: 12, year: 2026, today: '2026-12-07',
      txs: [
        inc('2026-12-01', 1500), exp('2026-12-05', 200),
        exp('2026-12-20', 999), // futuro: fora do mês até hoje
        inc('2026-11-02', 1000), exp('2026-11-07', 300),
        exp('2026-11-08', 5000), // depois do dia 7: fora do comparativo
      ],
    })
    expect(r.isCurrentMonth).toBe(true)
    expect(r.current).toEqual({ income: 1500, expenses: 200, left: 1300 })
    expect(r.comparison).toEqual({ income: 1000, expenses: 300, left: 700, label: '1 a 7 de novembro' })
  })

  it('limita o corte ao tamanho do mês anterior', () => {
    const r = buildMeuMes({ ...base, month: 3, year: 2026, today: '2026-03-31', txs: [exp('2026-02-28', 10)] })
    expect(r.comparison.label).toBe('1 a 28 de fevereiro')
    expect(r.comparison.expenses).toBe(10)
  })

  it('em mês passado compara meses inteiros', () => {
    const r = buildMeuMes({
      ...base, month: 10, year: 2026, today: '2026-12-07',
      txs: [exp('2026-10-31', 100), exp('2026-09-30', 50)],
    })
    expect(r.isCurrentMonth).toBe(false)
    expect(r.current.expenses).toBe(100)
    expect(r.comparison).toMatchObject({ expenses: 50, label: 'setembro' })
  })

  it('média ignora meses sem lançamento', () => {
    const r = buildMeuMes({
      ...base, month: 12, year: 2026, today: '2026-12-07',
      txs: [inc('2026-11-01', 3000), inc('2026-10-01', 1000), exp('2026-10-02', 400)],
    })
    expect(r.average).toEqual({ income: 2000, expenses: 200, months: 2 })
  })

  it('agrupa por categoria mãe e separa o que está sem categoria', () => {
    const r = buildMeuMes({
      ...base, month: 12, year: 2026, today: '2026-12-31',
      txs: [exp('2026-12-01', 100), exp('2026-12-02', 50, moradia), exp('2026-12-03', 30, null)],
    })
    expect(r.expensesByCategory.map(c => [c.name, c.amount])).toEqual([['Moradia', 150], ['Sem categoria', 30]])
    expect(r.uncategorizedExpenses).toBe(30)
  })
})

describe('computeHealth', () => {
  it('tudo na meta → saudável', () => {
    const h = computeHealth(10000, 7000, 60000, 3000)
    expect(h.level).toBe('good')
    expect(h.indicators.map(i => i.status)).toEqual(['ok', 'ok', 'ok'])
  })

  it('reserva baixa vira a frase principal', () => {
    const h = computeHealth(10000, 8000, 10400, 1000)
    expect(h.level).toBe('attention')
    expect(h.headline).toBe('Sua reserva cobre 1,3 meses de gastos.')
  })

  it('gastar mais que ganha tem frase própria', () => {
    const h = computeHealth(5000, 6000, 100000, 0)
    expect(h.headline).toBe('Você gastou mais do que ganhou nos últimos 3 meses.')
  })

  it('sem histórico → desconhecido', () => {
    expect(computeHealth(0, 0, 0, 0).level).toBe('unknown')
  })

  it('dois indicadores fora → alerta', () => {
    expect(computeHealth(10000, 9500, 1000, 6000).level).toBe('alert')
  })
})

describe('auxiliares', () => {
  it('converte contas fixas para valor mensal', () => {
    expect(monthlyFixedBills([
      { amount: 100, frequency: 'monthly' },
      { amount: 1200, frequency: 'yearly' },
      { amount: null, frequency: 'monthly' },
    ])).toBe(200)
  })

  it('changePct', () => {
    expect(changePct(150, 100)).toBe(0.5)
    expect(changePct(10, 0)).toBeNull()
  })
})

describe('splitByNature', () => {
  it('subcategoria herda a natureza da mãe e faz a média mensal', () => {
    const natures = new Map<string, string | null>([['moradia', 'essencial'], ['sal', null]])
    const r = splitByNature(
      [exp('2026-11-01', 300), exp('2026-10-01', 100, moradia), exp('2026-10-02', 60, null), inc('2026-10-03', 999)],
      natures, 2, 5000,
    )
    expect(r).toEqual({ base: 5000, amounts: { essencial: 200, estilo_de_vida: 0, financeiro: 0, none: 30 } })
  })

  it('sem nenhuma natureza preenchida → null', () => {
    expect(splitByNature([exp('2026-11-01', 300)], new Map(), 1, 1000)).toBeNull()
  })
})
