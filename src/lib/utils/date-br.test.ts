import { describe, it, expect } from 'vitest'
import { brToIso, isoToBr, maskBr } from './date-br'

describe('DateInput helpers', () => {
  it('mascara DD/MM/AAAA', () => {
    expect(maskBr('1')).toBe('1')
    expect(maskBr('1305')).toBe('13/05')
    expect(maskBr('13052027')).toBe('13/05/2027')
    expect(maskBr('13/05/20271')).toBe('13/05/2027')
  })
  it('converte ida e volta', () => {
    expect(isoToBr('2027-05-13')).toBe('13/05/2027')
    expect(brToIso('13/05/2027')).toBe('2027-05-13')
    expect(isoToBr(null)).toBe('')
  })
  it('recusa datas inexistentes', () => {
    expect(brToIso('31/02/2027')).toBe('')
    expect(brToIso('29/02/2028')).toBe('2028-02-29')
    expect(brToIso('13/13/2027')).toBe('')
    expect(brToIso('13/05')).toBe('')
  })
})
