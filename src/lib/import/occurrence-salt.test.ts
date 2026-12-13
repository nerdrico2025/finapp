import { describe, it, expect } from 'vitest'
import { withOccurrenceSalts } from './occurrence-salt'

const row = (amount: number, description: string, date = '2026-10-08', hashSalt?: string) =>
  ({ date, amount, description, type: amount >= 0 ? 'income' as const : 'expense' as const, hashSalt })

describe('withOccurrenceSalts', () => {
  it('mantém a 1ª ocorrência e numera as seguintes (Pix enviado e cancelado no mesmo dia)', () => {
    const out = withOccurrenceSalts([
      row(-129.99, 'Contas — Leste Telecom'),
      row(129.99, 'Contas — Leste Telecom'),
      row(-136, 'Contabilix'),
      row(136, 'Contabilix'),
    ])
    expect(out.map(r => r.hashSalt)).toEqual([undefined, '#2', undefined, '#2'])
  })

  it('não mexe em linhas diferentes nem no sal dos perfis sem repetição', () => {
    const out = withOccurrenceSalts([row(-10, 'A'), row(-10, 'B'), row(-10, 'A', '2026-10-09'), row(-5, 'X', '2026-10-08', 'sicredi:1')])
    expect(out.map(r => r.hashSalt)).toEqual([undefined, undefined, undefined, 'sicredi:1'])
  })

  it('é estável: o mesmo arquivo gera os mesmos sais', () => {
    const file = [row(-1, 'A'), row(-1, 'A'), row(-1, 'A')]
    expect(withOccurrenceSalts(file).map(r => r.hashSalt)).toEqual(withOccurrenceSalts(file).map(r => r.hashSalt))
    expect(withOccurrenceSalts(file).map(r => r.hashSalt)).toEqual([undefined, '#2', '#3'])
  })

  it('ignora linhas com erro', () => {
    const out = withOccurrenceSalts([{ ...row(0, 'Cabeçalho'), date: '', error: 'Data inválida' }, row(-1, 'A'), row(-1, 'A')])
    expect(out.map(r => r.hashSalt)).toEqual([undefined, undefined, '#2'])
  })
})
