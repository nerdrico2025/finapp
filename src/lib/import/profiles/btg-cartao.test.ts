import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { detectBtgCardCsv, parseBtgCardCsv, parseBtgAmount, btgCardPurchasesTotal, BTG_CARD_ID_PREFIX } from './btg-cartao'
import { detectSantanderCsv } from './santander'

const FIXTURE = readFileSync(fileURLToPath(new URL('../__fixtures__/btg-cartao-fatura.csv', import.meta.url)), 'utf8')

/** Fatura de janeiro com compra de dezembro, parcela 3/3, crédito e linha de total. */
const JANUARY = [
  ';;;;;;;',
  ';Fatura Cartão de Crédito;;;;;Janeiro/2027;',
  ';Período de Compras;;29/11 até 30/12;;Lançamentos Nacionais;;RR$ 0,00 ',
  ';Vencimento;;05/01;;Total da Fatura;;RR$ 0,00 ',
  ';Total de compras e despesas;;;RR$ 380,00 ;;;',
  ';Data;Descrição;;Valor;Tipo de compra;Código de autorização;Final Cartão',
  ';15/12;Mercado;;RR$ 1.200,00 ;Compra à vista;AAA111;1111',
  ';02/01;Posto;;RR$ 80,00 ;Compra à vista;BBB222;1111',
  ';10/10;Loja (3/3);;RR$ 100,00 ;Parcela sem juros;CCC333;1111',
  ';20/12;Estorno loja;;-RR$ 50,00 ;Estorno;DDD444;1111',
  ';Total;;;RR$ 1.330,00 ;;;',
].join('\r\n')

describe('parseBtgAmount', () => {
  it('aceita "RR$", sinal antes ou depois da moeda e milhar', () => {
    expect(parseBtgAmount('RR$ 32,99 ')).toBe(32.99)
    expect(parseBtgAmount('RR$ 1.234,56')).toBe(1234.56)
    expect(parseBtgAmount('-RR$ 5,00')).toBe(-5)
    expect(parseBtgAmount('RR$ -5,00')).toBe(-5)
    expect(parseBtgAmount('R$ 7,00')).toBe(7)
    expect(parseBtgAmount('abc')).toBeNull()
  })
})

describe('detectBtgCardCsv', () => {
  it('reconhece a fatura e não confunde com Santander', () => {
    expect(detectBtgCardCsv(FIXTURE)).toBe(true)
    expect(detectBtgCardCsv(JANUARY)).toBe(true)
    expect(detectSantanderCsv(FIXTURE)).toBe(false)
    expect(detectBtgCardCsv('Data;Descrição;Valor\n01/01/2026;x;1,00')).toBe(false)
  })
})

describe('parseBtgCardCsv — fatura de outubro/2026', () => {
  const rows = parseBtgCardCsv(FIXTURE)

  it('4 compras como despesa, ano da fatura, soma = total de compras', () => {
    expect(rows.map(r => [r.date, r.description, r.amount, r.type])).toEqual([
      ['2026-09-24', 'Objetiva', -32.99, 'expense'],
      ['2026-09-24', 'Auto Posto Nossa Senho', -50, 'expense'],
      ['2026-09-29', 'Facebk *xunsv52w34', -55.76, 'expense'],
      ['2026-09-30', 'Fleury (1/2)', -285.96, 'expense'],
    ])
    const total = btgCardPurchasesTotal(FIXTURE)
    expect(total).toBe(424.71)
    expect(Math.round(rows.reduce((a, r) => a - r.amount, 0) * 100) / 100).toBe(total)
  })

  it('id por cartão + autorização + parcela, também como sal do hash', () => {
    expect(rows[3].bankTransactionId).toBe(`${BTG_CARD_ID_PREFIX}8275:VWSQBJ:1/2:28596`)
    expect(new Set(rows.map(r => r.bankTransactionId)).size).toBe(4)
    expect(rows.every(r => r.hashSalt === r.bankTransactionId)).toBe(true)
  })
})

describe('parseBtgCardCsv — virada de ano, parcela antiga e crédito', () => {
  const rows = parseBtgCardCsv(JANUARY)

  it('compra de dezembro fica no ano anterior; de janeiro, no ano da fatura', () => {
    expect(rows.find(r => r.description === 'Mercado')?.date).toBe('2026-12-15')
    expect(rows.find(r => r.description === 'Posto')?.date).toBe('2027-01-02')
  })

  it('parcela 3/3 com data da compra original é lançada no período da fatura', () => {
    const p = rows.find(r => r.description === 'Loja (3/3)')
    expect(p?.date).toBe('2026-12-10')
    expect(p?.bankTransactionId).toBe(`${BTG_CARD_ID_PREFIX}1111:CCC333:3/3:10000`)
  })

  it('valor negativo é crédito (receita) e a linha de total é ignorada', () => {
    expect(rows.find(r => r.description === 'Estorno loja')).toMatchObject({ amount: 50, type: 'income' })
    expect(rows).toHaveLength(4)
    expect(rows.filter(r => r.error)).toEqual([])
  })
})
