import { describe, it, expect } from 'vitest'
import { payerIspbOf, suggestAccountFromPixId } from './pix-ispb'

const accounts = [
  { id: 'sic', name: 'Sicredi' },
  { id: 'btg', name: 'BTG' },
  { id: 'cbtg', name: 'Cartão BTG' },
  { id: 'mp', name: 'Mercado Pago' },
  { id: 'mpe', name: 'MP - Emergência' },
  { id: 'nu', name: 'Nubank' },
]

describe('payerIspbOf', () => {
  it('lê o ISPB do pagador no end-to-end ID', () => {
    expect(payerIspbOf('sicredi:E30306294202612071716000002P55ZL-CREDIT')).toBe('30306294')
    expect(payerIspbOf('E10573521202611081703WzBFTmCZwoz')).toBe('10573521')
    expect(payerIspbOf('sicredi:OC-A099E1D9CF1F455597E4A46A480250E3')).toBeNull()
    expect(payerIspbOf(null)).toBeNull()
  })
})

describe('suggestAccountFromPixId', () => {
  it('sugere a única conta com o nome do banco', () => {
    expect(suggestAccountFromPixId('sicredi:E18236120202611031301s00fc726ce7-CREDIT', accounts, 'sic')).toBe('nu')
    expect(suggestAccountFromPixId('sicredi:E10573521202611281624Ey0tih3QP4E-CREDIT', accounts, 'sic')).toBe('mp')
  })
  it('entre várias, fica com a de nome exato', () => {
    expect(suggestAccountFromPixId('sicredi:E30306294202612071716000002P55ZL-CREDIT', accounts, 'sic')).toBe('btg')
  })
  it('não sugere quando continua empatado', () => {
    const two = [{ id: 'a', name: 'BTG PF' }, { id: 'b', name: 'BTG PJ' }]
    expect(suggestAccountFromPixId('E30306294202612071716000002P55ZL', two, 'sic')).toBeNull()
  })
  it('não sugere banco desconhecido nem a própria conta', () => {
    expect(suggestAccountFromPixId('sicredi:E99999999202612071716000002P55ZL', accounts, 'sic')).toBeNull()
    expect(suggestAccountFromPixId('E01181521202612071716000002P55ZL', accounts, 'sic')).toBeNull()
  })
})
