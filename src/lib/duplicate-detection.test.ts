import { describe, it, expect } from 'vitest'
import { distinctBankIds, isDuplicateCandidate, isSameFileRepeat } from './duplicate-detection'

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

describe('isSameFileRepeat (linha repetida no mesmo arquivo)', () => {
  const r = (date: string, amount: number, description: string) => ({ date, amount, description })
  it('só a mesma linha de novo conta como repetida', () => {
    expect(isSameFileRepeat(r('2026-12-07', -10500, 'Contas — Vr Imoveis'), r('2026-12-07', -10500, 'Contas — Ilaini Imóveis'))).toBe(false)
    expect(isSameFileRepeat(r('2026-12-09', -2000, 'Retailers Br Servicos'), r('2026-12-08', -2000, 'Transferência — Rafael'))).toBe(false)
    expect(isSameFileRepeat(r('2026-10-12', -129.99, 'Contas — Leste Telecom'), r('2026-10-08', -129.99, 'Contas — Leste Telecom'))).toBe(false)
    expect(isSameFileRepeat(r('2026-10-08', 136, 'Contabilix'), r('2026-10-08', -136, 'Contabilix'))).toBe(false)
    expect(isSameFileRepeat(r('2026-10-08', -45.16, 'Telefonica  Bras'), r('2026-10-08', -45.16, 'telefonica bras'))).toBe(true)
  })
})
