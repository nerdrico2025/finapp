import { describe, it, expect } from 'vitest'
import { applyInitialBalanceChange, computeNetWorth, computeTotalBalance, groupAccountsBySection } from './balance'

const acc = (type: 'checking' | 'savings' | 'credit_card' | 'investment' | 'wallet' | 'other', balance: number, include_in_total = true) =>
  ({ type, balance, include_in_total })

describe('computeTotalBalance', () => {
  it('soma corrente, poupança, cartão e carteira; nunca investimentos nem outras', () => {
    expect(computeTotalBalance([
      acc('checking', 1000),
      acc('savings', 500),
      acc('credit_card', -300),
      acc('wallet', 50),
      acc('investment', 10_000),
      acc('other', 999),
    ])).toBe(1250)
  })

  it('respeita include_in_total, inclusive para investimentos (que já ficam fora)', () => {
    expect(computeTotalBalance([acc('checking', 1000, false), acc('wallet', 20), acc('investment', 5, true)])).toBe(20)
  })
})

describe('computeTotalBalance — contas inativas', () => {
  it('ignora is_active=false por conta própria, mesmo que a consulta traga a conta', () => {
    expect(computeTotalBalance([
      { type: 'checking', balance: 1000, include_in_total: true, is_active: true },
      { type: 'checking', balance: 700, include_in_total: true, is_active: false },
      { type: 'wallet', balance: 30, include_in_total: true }, // sem o campo: ativa
    ])).toBe(1030)
  })
})

describe('groupAccountsBySection', () => {
  it('ordena as seções, omite as vazias e marca as que ficam fora do total', () => {
    const sections = groupAccountsBySection([
      acc('investment', 100), acc('savings', 10), acc('checking', 5), acc('other', 1),
    ])
    expect(sections.map(s => [s.title, s.accounts.length, s.subtotal, s.inTotal])).toEqual([
      ['Contas correntes', 2, 15, true],
      ['Investimentos', 1, 100, false],
      ['Outras', 1, 1, false],
    ])
  })
})

describe('computeNetWorth', () => {
  it('soma tudo, investimentos e cartões incluídos, e ignora inativas', () => {
    const nw = computeNetWorth([
      { type: 'checking', balance: 1000, is_active: true },
      { type: 'wallet', balance: 50, is_active: true },
      { type: 'investment', balance: 500, is_active: true },
      { type: 'credit_card', balance: -200, is_active: true },
      { type: 'checking', balance: 9999, is_active: false },
    ])
    expect(nw).toEqual({ cash: 1050, invested: 500, positions: 0, cards: -200, other: 0, total: 1350 })
  })

  it('soma a carteira das contas ativas, fora do saldo da conta', () => {
    const nw = computeNetWorth([
      { id: 'necton', type: 'investment', balance: 5079.24, is_active: true },
      { id: 'velha', type: 'investment', balance: 0, is_active: false },
    ], { necton: 9212.22, velha: 1000 })
    expect(nw).toMatchObject({ invested: 5079.24, positions: 9212.22, total: 14291.46 })
  })
})

describe('applyInitialBalanceChange', () => {
  it('move o saldo atual pela diferença do saldo inicial', () => {
    expect(applyInitialBalanceChange(0, 0, 1500.25)).toEqual({ initialBalance: 1500.25, balance: 1500.25 })
    expect(applyInitialBalanceChange(100, -415, 50)).toEqual({ initialBalance: 50, balance: -465 })
  })
  it('aceita saldo inicial negativo e arredonda em centavos', () => {
    expect(applyInitialBalanceChange(0.1, 0.3, -0.2)).toEqual({ initialBalance: -0.2, balance: 0 })
  })
})
