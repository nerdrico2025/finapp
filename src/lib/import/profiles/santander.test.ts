import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { detectSantanderCsv, parseSantanderCsv, SANTANDER_ID_PREFIX } from './santander'
import { detectSicrediCsv, checkBalanceChain } from './sicredi'
import { detectBtgCardCsv } from './btg-cartao'
import { csvToRaw, parseCsvRecords } from '@/lib/import/csv'

const FIXTURE = readFileSync(fileURLToPath(new URL('../__fixtures__/santander-extrato.csv', import.meta.url)), 'utf8')
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100

describe('parseCsvRecords', () => {
  it('mantém quebras de linha e ";" dentro de aspas e trata aspas escapadas', () => {
    expect(parseCsvRecords('a;"b\nc";d\r\n1;"x;y";"diz ""oi"""\n')).toEqual([
      ['a', 'b\nc', 'd'],
      ['1', 'x;y', 'diz "oi"'],
    ])
  })
})

describe('detectSantanderCsv', () => {
  it('reconhece a fixture e não confunde com outros perfis', () => {
    expect(detectSantanderCsv(FIXTURE)).toBe(true)
    expect(detectBtgCardCsv(FIXTURE)).toBe(false)
    expect(detectSicrediCsv(csvToRaw(FIXTURE).headers)).toBe(false)
  })

  it('não reconhece CSV genérico nem Sicredi', () => {
    expect(detectSantanderCsv('Data;Descrição;Valor;Saldo\n01/01/2026;x;-1,00;2,00')).toBe(false)
    expect(detectSantanderCsv('Data;Descricao;CodTransacao;Identificador;Tipo;Valor;Saldo\n')).toBe(false)
  })
})

describe('parseSantanderCsv — fixture anonimizada', () => {
  const rows = parseSantanderCsv(FIXTURE)

  it('12 lançamentos, sem erro, com descrição multilinha unida', () => {
    expect(rows).toHaveLength(12)
    expect(rows.filter(r => r.error)).toEqual([])
    expect(rows[0]).toMatchObject({ date: '2026-10-23', description: 'Pix enviado - Fulano de tal', amount: -1461.42, type: 'expense' })
    expect(rows[1].description).toBe('Transferencia entre contas - De: 0001.01.000001-0')
    expect(rows[3].description).toBe('Tarifa mensalidade pacote servicos - Setembro / 2026')
  })

  it('receitas e despesas batem com o arquivo', () => {
    expect(sum(rows.filter(r => r.amount > 0).map(r => r.amount))).toBe(3475.82)
    expect(sum(rows.filter(r => r.amount < 0).map(r => r.amount))).toBe(-3475.82)
  })

  it('coluna Saldo fecha (arquivo do mais recente para o mais antigo)', () => {
    expect(checkBalanceChain(rows)).toMatchObject({ ok: true, openingBalance: 0, closingBalance: 0 })
  })

  it('ids sintéticos únicos, estáveis e usados como sal do hash', () => {
    const ids = rows.map(r => r.bankTransactionId)
    expect(ids.every(id => id?.startsWith(`${SANTANDER_ID_PREFIX}1234-010123456:`))).toBe(true)
    expect(new Set(ids).size).toBe(rows.length)
    expect(rows.every(r => r.hashSalt === r.bankTransactionId)).toBe(true)
    expect(parseSantanderCsv(FIXTURE).map(r => r.bankTransactionId)).toEqual(ids)
    // Mesmo dia, mesmo valor (tarifas de 09/09): saldo diferente distingue.
    const tarifas = rows.filter(r => r.date === '2026-09-09' && r.amount === -86.1)
    expect(tarifas).toHaveLength(2)
    expect(tarifas[0].bankTransactionId).not.toBe(tarifas[1].bankTransactionId)
  })

  it('valor não numérico vira erro, não 0 silencioso', () => {
    const text = 'Extrato de conta corrente\nAgência;1\nConta;2\n\nLançamentos:\nData;Descrição;Valor;Saldo\n01/11/2026;Algo;abc;1,00\n'
    const [r] = parseSantanderCsv(text)
    expect(r.error).toMatch(/Valor não reconhecido/)
  })
})

describe('parseSantanderCsv — remuneração', () => {
  it('"Remuneracao aplicacao automatica" sugere Rendimentos e não é transferência', () => {
    const rows = parseSantanderCsv(FIXTURE).filter(r => /Remuneracao/.test(r.description))
    expect(rows).toHaveLength(2)
    expect(rows.every(r => r.categoryHint === 'Rendimentos' && r.noTransfer && r.type === 'income')).toBe(true)
  })
})
