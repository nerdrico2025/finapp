import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { detectClearPdf, parseClearPdf, clearClosingBalance, CLEAR_ID_PREFIX } from './clear'
import { detectMercadoPagoPdf } from './mercadopago'
import { detectNectonPdf } from './necton'
import { checkBalanceChain } from './sicredi'

/** Texto do pdf-parse de um extrato real, com nome, conta e documento trocados. */
const FIXTURE = readFileSync(fileURLToPath(new URL('../__fixtures__/clear-extrato.txt', import.meta.url)), 'utf8')

describe('detectClearPdf', () => {
  it('reconhece o extrato da Clear e só ele', () => {
    expect(detectClearPdf(FIXTURE)).toBe(true)
    expect(detectMercadoPagoPdf(FIXTURE)).toBe(false)
    expect(detectNectonPdf(FIXTURE)).toBe(false)
    expect(detectClearPdf('EXTRATO\n01/10/2026 PIX 10,00')).toBe(false)
  })
})

describe('parseClearPdf', () => {
  const rows = parseClearPdf(FIXTURE)

  it('8 lançamentos sem erro, com valor (não o saldo) e ids únicos', () => {
    expect(rows).toHaveLength(8)
    expect(rows.filter(r => r.error)).toEqual([])
    expect(rows[0]).toMatchObject({ date: '2026-10-27', amount: -106.97, balance: 0, description: 'Pix enviado para Fulano de Tal Silva' })
    expect(rows[2]).toMatchObject({ date: '2026-10-14', amount: -4300, balance: 0 })
    const ids = rows.map(r => r.bankTransactionId)
    expect(ids.every(id => id?.startsWith(`${CLEAR_ID_PREFIX}12345678:`))).toBe(true)
    expect(new Set(ids).size).toBe(8)
  })

  it('Pix/TED do próprio titular é transferência; envio para conta investimento é Aplicação', () => {
    const inv = rows.filter(r => r.investment)
    expect(inv).toHaveLength(1)
    expect(inv[0]).toMatchObject({ amount: -2000, noTransfer: true })
    expect(rows.filter(r => !r.investment).every(r => r.ownTransfer)).toBe(true)
  })

  it('saldo bate com o lançamento anterior e com o saldo final', () => {
    expect(checkBalanceChain(rows).ok).toBe(true)
    expect(clearClosingBalance(FIXTURE)).toBe(0)
  })

  it('Pix para outra pessoa não vira transferência própria', () => {
    const t = FIXTURE.replace('27/10/26 às 07:28:47 Pix enviado para Fulano de Tal Silva', '27/10/26 às 07:28:47 Pix enviado para Beltrano Souza')
    expect(parseClearPdf(t)[0].ownTransfer).toBeUndefined()
  })
})
