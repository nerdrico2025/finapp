import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  detectMercadoPagoPdf, parseMercadoPagoPdf, mercadoPagoSummary, classifyMercadoPago, MERCADOPAGO_ID_PREFIX,
} from './mercadopago'
import { checkBalanceChain } from './sicredi'

/** Texto do pdf-parse de um extrato real, com nomes e documentos trocados. */
const FIXTURE = readFileSync(fileURLToPath(new URL('../__fixtures__/mercadopago-extrato.txt', import.meta.url)), 'utf8')
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100

describe('detectMercadoPagoPdf', () => {
  it('reconhece o extrato e ignora outros PDFs', () => {
    expect(detectMercadoPagoPdf(FIXTURE)).toBe(true)
    expect(detectMercadoPagoPdf('EXTRATO\n01/10/2026 PIX 10,00')).toBe(false)
  })
})

describe('parseMercadoPagoPdf — extrato de outubro', () => {
  const rows = parseMercadoPagoPdf(FIXTURE)

  it('37 lançamentos, sem erro, com ID da operação único', () => {
    expect(rows).toHaveLength(37)
    expect(rows.filter(r => r.error)).toEqual([])
    const ids = rows.map(r => r.bankTransactionId)
    expect(ids.every(id => id?.startsWith(MERCADOPAGO_ID_PREFIX))).toBe(true)
    expect(new Set(ids).size).toBe(37)
    expect(rows.every(r => r.hashSalt === r.bankTransactionId)).toBe(true)
  })

  it('entradas e saídas batem com o resumo do PDF', () => {
    expect(sum(rows.filter(r => r.amount > 0).map(r => r.amount))).toBe(21436.56)
    expect(sum(rows.filter(r => r.amount < 0).map(r => r.amount))).toBe(-21454.75)
  })

  it('saldo fecha com o saldo inicial e final do cabeçalho', () => {
    const chk = checkBalanceChain(rows)
    expect(chk).toMatchObject({ ok: true, openingBalance: 28.19, closingBalance: 10 })
    expect(mercadoPagoSummary(FIXTURE)).toEqual({ opening: 28.19, closing: 10 })
  })

  it('descrição em várias linhas e começo na página anterior', () => {
    expect(rows[6]).toMatchObject({ date: '2026-10-07', description: 'Pix enviado Fulano de Tal', amount: -428 })
    const split = rows.find(r => r.bankTransactionId === `${MERCADOPAGO_ID_PREFIX}183057096477`)
    expect(split).toMatchObject({ date: '2026-10-14', description: 'Dinheiro reservado Cofrinho Mercado Livre', amount: -150, balance: 2450 })
    expect(rows.some(r => /Data de gera|SAC|ouvidoria/i.test(r.description))).toBe(false)
  })

  it('Rendimentos é receita em Rendimentos; reservar/retirar do cofrinho é Aplicação/Resgate', () => {
    const rend = rows.filter(r => r.description === 'Rendimentos')
    expect(rend).toHaveLength(17)
    expect(rend.every(r => r.type === 'income' && r.categoryHint === 'Rendimentos' && r.noTransfer && !r.investment)).toBe(true)
    const reserve = rows.filter(r => /^Dinheiro (reservado|retirado)/.test(r.description))
    expect(reserve).toHaveLength(9)
    expect(reserve.every(r => r.investment && r.noTransfer)).toBe(true)
    expect(rows.filter(r => /^Pix/.test(r.description)).every(r => !r.investment && !r.noTransfer)).toBe(true)
  })
})

describe('classifyMercadoPago', () => {
  it('classifica pela descrição', () => {
    expect(classifyMercadoPago('Rendimentos')).toBe('yield')
    expect(classifyMercadoPago('Dinheiro reservado Economia')).toBe('reserve')
    expect(classifyMercadoPago('Dinheiro retirado Emergências')).toBe('reserve')
    expect(classifyMercadoPago('Pagamento de assinatura Meli+')).toBe('other')
  })
})
