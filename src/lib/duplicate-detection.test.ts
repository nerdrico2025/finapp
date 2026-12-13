import { describe, it, expect } from 'vitest'
import { distinctBankIds, isDuplicateCandidate } from './duplicate-detection'

describe('distinctBankIds', () => {
  it('IDs diferentes do mesmo esquema são lançamentos diferentes', () => {
    expect(distinctBankIds('sicredi:E700A', 'sicredi:E700B')).toBe(true)
    expect(distinctBankIds('123', '456')).toBe(true)
  })
  it('igual, ausente ou de esquema diferente não decide', () => {
    expect(distinctBankIds('sicredi:E700A', 'sicredi:E700A')).toBe(false)
    expect(distinctBankIds('sicredi:E700A', null)).toBe(false)
    expect(distinctBankIds(undefined, '123')).toBe(false)
    expect(distinctBankIds('sicredi:E700A', '123')).toBe(false)
  })
  it('sem os IDs, três Pix iguais no mesmo dia parecem duplicata (por isso o ID decide)', () => {
    const pix = { type: 'expense', amount: -149.37, date: '2026-11-23', description: 'PAGAMENTO PIX - 82951310000156 SECRETARIA DE ESTADO DA FAZENDA' }
    expect(isDuplicateCandidate(pix, pix)).toBe(true)
  })
})
