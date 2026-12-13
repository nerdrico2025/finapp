import { describe, it, expect } from 'vitest'
import {
  parseInstallment, addMonths, buildCardPlans, buildManualPlan, buildOverview,
  matchCandidates, type CardTx, type ManualPlanRow, type PaymentRow,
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

const pays = (planId: string, numbers: number[], over: Partial<PaymentRow> = {}): PaymentRow[] =>
  numbers.map(n => ({ plan_id: planId, number: n, paid_at: '2026-01-01', amount: 640, transaction_id: null, ...over }))

describe('planos manuais', () => {
  // Compra em 3x de R$ 640, 1ª vence 25/12/2026
  const milhas = manual({
    id: 'p1', name: 'Milhas', kind: 'purchase', installment_amount: 640, total_installments: 3,
    paid_installments: 0, first_due_date: '2026-12-25', match_text: null,
  })

  it('lista todas as parcelas com vencimento e status', () => {
    const p = buildManualPlan(milhas, [], [], '2026-12-13')
    expect(p.installments.map(i => [i.number, i.dueDate, i.status])).toEqual([
      [1, '2026-12-25', 'pending'], [2, '2027-01-25', 'pending'], [3, '2027-02-25', 'pending'],
    ])
    expect(p).toMatchObject({ paid: 0, remaining: 3, suggested: 0, nextDue: '2026-12-25', lastDue: '2027-02-25' })
  })

  it('parcela confirmada fica paga, mesmo fora de ordem', () => {
    const p = buildManualPlan(milhas, pays('p1', [2]), [], '2027-01-30')
    expect(p.installments.map(i => i.status)).toEqual(['overdue', 'paid', 'pending'])
    expect(p).toMatchObject({ paid: 1, remaining: 2, nextDue: '2026-12-25', remainingAmount: 1280 })
  })

  it('despesa do extrato vira sugestão, sem dar baixa', () => {
    const txs = [
      { id: 't1', date: '2026-12-24', amount: -640, description: 'COMPRA MILHAS SMILES' }, // parcela 1
      { id: 't2', date: '2026-12-24', amount: -60, description: 'MILHAS taxa' }, // valor longe
      { id: 't3', date: '2026-10-01', amount: -640, description: 'MILHAS' }, // antes da janela
    ]
    const p = buildManualPlan(milhas, [], txs, '2026-12-26')
    expect(p.paid).toBe(0)
    expect(p.suggested).toBe(1)
    expect(p.installments[0]).toMatchObject({ status: 'suggested', transaction: { id: 't1' } })
  })

  it('liga a sugestão à parcela de vencimento mais próximo', () => {
    const txs = [{ id: 't5', date: '2027-01-20', amount: -650, description: 'Milhas' }]
    const p = buildManualPlan(milhas, pays('p1', [1]), txs, '2027-01-21')
    expect(p.installments.map(i => i.status)).toEqual(['paid', 'suggested', 'pending'])
  })

  it('não sugere transação já usada, recusada ou de outro texto', () => {
    const tx = { id: 't1', date: '2026-12-24', amount: -640, description: 'MILHAS' }
    expect(matchCandidates(milhas, [tx], new Set(['t1']))).toEqual([])
    expect(matchCandidates({ ...milhas, ignored_transaction_ids: ['t1'] }, [tx])).toEqual([])
    expect(matchCandidates({ ...milhas, match_text: 'caixa habitação' }, [tx])).toEqual([])
  })

  it('a transação vinculada aparece na parcela paga', () => {
    const tx = { id: 't1', date: '2026-12-24', amount: -640, description: 'MILHAS' }
    const p = buildManualPlan(milhas, pays('p1', [1], { transaction_id: 't1' }), [tx], '2026-12-26', new Set(['t1']))
    expect(p.installments[0]).toMatchObject({ status: 'paid', transaction: { id: 't1' } })
    expect(p.suggested).toBe(0)
  })

  it('sem a tabela de parcelas, usa paid_installments como 1..N', () => {
    const p = buildManualPlan(manual(), null, [], '2026-12-12')
    expect(p).toMatchObject({ paid: 40, remaining: 320, nextDue: '2026-12-10', lastDue: '2053-07-10' })
    expect(p.remainingAmount).toBe(320 * 2950)
  })

  it('ignora parcelas acima do total', () => {
    const p = buildManualPlan(milhas, pays('p1', [1, 2, 3, 4]), [], '2026-12-13')
    expect(p).toMatchObject({ paid: 3, remaining: 0, nextDue: null })
  })
})

describe('buildOverview', () => {
  it('resume o que falta e distribui as próximas parcelas por mês', () => {
    const plans = [
      ...buildCardPlans([card('1', '2026-12-05', 'Notebook (3/4)', -400)]),
      buildManualPlan(manual({ total_installments: 45, paid_installments: 42, first_due_date: '2023-03-10', match_text: null }), null, [], '2026-12-12'),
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
    expect(o.remainingByGroup).toEqual({ purchases: 400, debts: 3 * 2950 })
    expect(o.countByGroup).toEqual({ purchases: 1, debts: 1 })
    expect(o.upcoming[0].byGroup).toEqual({ purchases: 0, debts: 3 * 2950 })
    expect(o.upcoming[1].byGroup).toEqual({ purchases: 400, debts: 0 })
  })
})
