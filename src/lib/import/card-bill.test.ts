import { describe, it, expect } from 'vitest'
import {
  detectTransfers,
  findCardBillPayments,
  isCardBillPayment,
  matchCardBillAccount,
  type DetectionAccount,
  type DetectionExisting,
} from './transfer-detection'

const ITAU = 'acc-itau'
const CARTAO_BTG = 'acc-cartao-btg'
const CARTAO_NU = 'acc-cartao-nu'

const oneCard: DetectionAccount[] = [
  { id: ITAU, name: 'Itaú', type: 'checking' },
  { id: CARTAO_BTG, name: 'Cartão BTG', type: 'credit_card' },
]
const twoCards: DetectionAccount[] = [...oneCard, { id: CARTAO_NU, name: 'Nubank Cartão', type: 'credit_card' }]

const expense = (id: string, accountId: string, description: string, amount = 766): DetectionExisting => ({
  id, accountId, date: '2026-12-05', amount, type: 'expense', description,
  transferPairId: null, isMirror: false, destinationAccountId: null, importHash: null, bankTransactionId: null,
})

describe('isCardBillPayment', () => {
  it.each([
    'PAGTO FATURA',
    'Pagamento fatura cartão BTG',
    'PGTO FATURA CARTAO',
    'Pagamento cartão de crédito',
    'Débito automático fatura',
    'Fatura do cartão',
  ])('reconhece "%s"', d => expect(isCardBillPayment(d)).toBe(true))

  it.each([
    'Pagamento recebido',
    'Pix enviado Rafael',
    'Supermercado Fatura Nova', // "fatura" sem pagamento nem cartão
    'Pagamento Aline Cavalcante Farias',
  ])('ignora "%s"', d => expect(isCardBillPayment(d)).toBe(false))
})

describe('matchCardBillAccount (Sinal C)', () => {
  it('com um cartão, é ele', () => {
    expect(matchCardBillAccount('PAGTO FATURA', oneCard, ITAU)).toBe(CARTAO_BTG)
  })
  it('com vários, escolhe pela palavra própria do nome', () => {
    expect(matchCardBillAccount('Pagamento fatura BTG', twoCards, ITAU)).toBe(CARTAO_BTG)
    expect(matchCardBillAccount('PAGTO FATURA NUBANK', twoCards, ITAU)).toBe(CARTAO_NU)
  })
  it('com vários e descrição genérica, nenhum', () => {
    expect(matchCardBillAccount('PAGTO FATURA', twoCards, ITAU)).toBeNull()
  })
  it('nunca a partir do próprio cartão', () => {
    expect(matchCardBillAccount('Pagamento fatura', oneCard, CARTAO_BTG)).toBeNull()
  })
})

describe('detectTransfers com pagamento de fatura', () => {
  it('saída "PAGTO FATURA" sem o extrato do cartão vira par pendente com o cartão', () => {
    const [d] = detectTransfers([{ accountId: ITAU, date: '2026-12-05', description: 'PAGTO FATURA', amount: -766 }], oneCard, [])
    expect(d.status).toBe('pending')
    expect(d.action).toEqual({ kind: 'createPair', counterpartAccountId: CARTAO_BTG })
    expect(d.destinationAccountId).toBe(CARTAO_BTG)
  })

  it('casa com o "Pagamento recebido" já importado no cartão', () => {
    const recebido: DetectionExisting = { ...expense('e1', CARTAO_BTG, 'Pagamento recebido'), type: 'income' }
    const [d] = detectTransfers([{ accountId: ITAU, date: '2026-12-05', description: 'PAGTO FATURA', amount: -766 }], oneCard, [recebido])
    expect(d.status).toBe('matched')
    expect(d.action).toEqual({ kind: 'convert', existingId: 'e1' })
  })

  it('entrada com "fatura" não é tratada como pagamento', () => {
    const [d] = detectTransfers([{ accountId: ITAU, date: '2026-12-05', description: 'Estorno fatura', amount: 50 }], oneCard, [])
    expect(d.status).toBe('none')
  })

  it('compra comum continua despesa', () => {
    const [d] = detectTransfers([{ accountId: ITAU, date: '2026-12-05', description: 'Restaurante', amount: -80 }], oneCard, [])
    expect(d.status).toBe('none')
  })
})

describe('findCardBillPayments (revisão do histórico)', () => {
  it('propõe despesas de fatura pela descrição e pela categoria', () => {
    const txs = [
      expense('a', ITAU, 'PAGTO FATURA'),
      expense('b', ITAU, 'Débito automático 1234'),
      expense('c', ITAU, 'Padaria'),
      expense('d', CARTAO_BTG, 'Pagamento fatura'), // no próprio cartão: ignora
    ]
    const res = findCardBillPayments(txs, oneCard, new Set(['b']), new Set())
    expect(res).toEqual([
      { id: 'a', cardAccountId: CARTAO_BTG },
      { id: 'b', cardAccountId: CARTAO_BTG },
    ])
  })

  it('sem cartão cadastrado, não propõe nada', () => {
    const res = findCardBillPayments([expense('a', ITAU, 'PAGTO FATURA')], [oneCard[0]], new Set(), new Set())
    expect(res).toEqual([])
  })

  it('pula as que já entraram como par pelo Sinal A', () => {
    const res = findCardBillPayments([expense('a', ITAU, 'PAGTO FATURA')], oneCard, new Set(), new Set(['a']))
    expect(res).toEqual([])
  })

  it('com vários cartões e descrição genérica, propõe sem cartão escolhido', () => {
    const res = findCardBillPayments([expense('a', ITAU, 'PAGTO FATURA')], twoCards, new Set(), new Set())
    expect(res).toEqual([{ id: 'a', cardAccountId: null }])
  })
})
