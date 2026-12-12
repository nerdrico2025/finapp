import { describe, it, expect } from 'vitest'
import {
  parseInstallment, addMonths, buildCardPlans, buildManualPlan, buildOverview,
  matchPayments, type CardTx, type ManualPlanRow,
} from './core'

describe('parseInstallment', () => {
  it('lê os formatos comuns', () => {
    expect(parseInstallment('Fleury (1/2)')).toEqual({ k: 1, n: 2, base: 'Fleury' })
    expect(parseInstallment('MAGAZINE LUIZA PARC 03/10')).toEqual({ k: 3, n: 10, base: 'MAGAZINE LUIZA' })
    expect(parseInstallment('Loja X - Parcela 3/10')).toEqual({ k: 3, n: 10, base: 'Loja X' })
    expect(parseInstallment('Loja X parcela 3 de 10')).toEqual({ k: 3, n: 10, base: 'Loja X' })
    expect(parseInstallment('CAIXA HABITACAO PARC 12/360')?.n).toBe(360)
  })

  it('só aceita "LOJA 03/10" solto em conta de cartão', () => {
    expect(parseInstallment('NETSHOES 03/10')).toBeNull()
    expect(parseInstallment('NETSHOES 03/10', true)).toEqual({ k: 3, n: 10, base: 'NETSHOES' })
  })

  it('rejeita o que não é parcela', () => {
    expect(parseInstallment('PIX 15/09', true)).toBeNull() // k > n
    expect(parseInstallment('Mercado (1/1)')).toBeNull()
    expect(parseInstallment('Uber')).toBeNull()
    expect(parseInstallment(null)).toBeNull()
  })
})

describe('addMonths', () => {
  it('ajusta o fim do mês', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15')
    expect(addMonths('2026-03-10', -3)).toBe('2025-12-10')
  })
})

const card = (id: string, date: string, desc: string, amount: number, account = 'c1'): CardTx => ({
  id, date, amount, description: desc, account_id: account, account_name: 'BTG', account_type: 'credit_card',
})

describe('buildCardPlans', () => {
  it('agrupa as parcelas da mesma compra e calcula o que falta', () => {
    const plans = buildCardPlans([
      card('1', '2026-09-30', 'Fleury (1/3)', -285.96),
      card('2', '2026-10-30', 'Fleury (2/3)', -285.96),
      card('3', '2026-10-05', 'Notebook (2/10)', -400),
      card('4', '2026-11-05', 'Notebook (3/10)', -400),
      card('5', '2026-11-06', 'Mercado', -50),
    ])
    expect(plans).toHaveLength(2)
    const fleury = plans.find(p => p.name === 'Fleury')!
    expect(fleury).toMatchObject({ paid: 2, total: 3, remaining: 1, remainingAmount: 285.96, nextDue: '2026-11-30', lastDue: '2026-11-30' })
    const nb = plans.find(p => p.name === 'Notebook')!
    expect(nb).toMatchObject({ paid: 3, remaining: 7, remainingAmount: 2800, lastDue: '2027-06-05' })
  })

  it('separa duas compras iguais feitas em meses diferentes', () => {
    const plans = buildCardPlans([
      card('1', '2026-08-10', 'Loja (1/3)', -100),
      card('2', '2026-09-10', 'Loja (2/3)', -100),
      card('3', '2026-11-10', 'Loja (1/3)', -100),
    ])
    expect(plans).toHaveLength(2)
    expect(plans.map(p => p.paid).sort()).toEqual([1, 2])
  })

  it('tolera centavos de diferença e ignora parcela repetida e estorno', () => {
    const plans = buildCardPlans([
      card('1', '2026-10-01', 'TV (1/2)', -500.01),
      card('2', '2026-11-01', 'TV (2/2)', -500),
      card('3', '2026-11-01', 'TV (2/2)', -500),
      card('4', '2026-11-02', 'TV (2/2)', 500),
    ])
    expect(plans).toHaveLength(1)
    expect(plans[0]).toMatchObject({ paid: 2, remaining: 0, nextDue: null })
  })

  it('separa contas diferentes', () => {
    const plans = buildCardPlans([
      card('1', '2026-10-01', 'TV (1/2)', -500, 'a'),
      card('2', '2026-10-01', 'TV (1/2)', -500, 'b'),
    ])
    expect(plans).toHaveLength(2)
  })
})

const manual = (over: Partial<ManualPlanRow> = {}): ManualPlanRow => ({
  id: 'm1', name: 'Apartamento', kind: 'financing',
  installment_amount: 2950, total_installments: 360, paid_installments: 40,
  paid_through: '2026-11-30', first_due_date: '2023-08-10',
  match_text: 'caixa habitação', outstanding_balance: null, balance_as_of: null,
  contemplated: false, credit_value: null, notes: null,
  ...over,
})

describe('planos manuais', () => {
  const txs = [
    { id: 't1', date: '2026-11-10', amount: -2950, description: 'CAIXA HABITACAO' }, // antes de paid_through
    { id: 't2', date: '2026-12-10', amount: -3010.5, description: 'Pagamento CAIXA HABITACAO' }, // conta
    { id: 't3', date: '2026-12-11', amount: -150, description: 'CAIXA HABITACAO tarifa' }, // valor longe
  ]

  it('soma o informado com o reconhecido no extrato', () => {
    expect(matchPayments(manual(), txs).map(t => t.id)).toEqual(['t2'])
    const p = buildManualPlan(manual(), txs)
    expect(p).toMatchObject({ paid: 41, remaining: 319, autoMatched: 1, nextDue: '2027-01-10', lastDue: '2053-07-10' })
    expect(p.remainingAmount).toBe(319 * 2950)
  })

  it('sem texto de busca não reconhece nada', () => {
    expect(buildManualPlan(manual({ match_text: null }), txs).paid).toBe(40)
  })

  it('nunca passa do total', () => {
    expect(buildManualPlan(manual({ total_installments: 40 }), txs)).toMatchObject({ paid: 40, remaining: 0, nextDue: null })
  })
})

describe('buildOverview', () => {
  it('resume o que falta e distribui as próximas parcelas por mês', () => {
    const plans = [
      ...buildCardPlans([card('1', '2026-12-05', 'Notebook (3/4)', -400)]),
      buildManualPlan(manual({ total_installments: 45, paid_installments: 42, first_due_date: '2023-03-10', match_text: null }), []),
    ]
    // manual: parcela 43 venceu em 2026-09-10 (atrasada), 44 em out, 45 em nov
    const o = buildOverview(plans, '2026-12-12')
    expect(o.active).toHaveLength(2)
    expect(o.active[0].kind).toBe('card')
    expect(o.totalRemaining).toBe(400 + 3 * 2950)
    expect(o.upcoming[0].month).toBe('2026-12')
    expect(o.upcoming[0].items.filter(i => i.overdue)).toHaveLength(3)
    expect(o.upcoming[1]).toMatchObject({ month: '2027-01', total: 400 })
    expect(o.nextMonthTotal).toBe(400)
  })
})
