import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { detectNectonWorkbook, parseNectonWorkbook, cellToIsoDate, NECTON_ID_PREFIX, NECTON_PROVISIONED_WARNING, type Workbook } from './necton'
import { checkBalanceChain } from './sicredi'

/** Serial do Excel para yyyy-mm-dd (sistema 1900). */
const serial = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000

const CAPA = [
  ['', '', 'Extrato da Conta Investimento'],
  ['', '', 'Período de 23/10/26 a 06/12/26'],
  ['', '', 'Banco: BTG Pactual'],
  ['', '', 'Conta Controle: 001234567'],
]

const CONTA = [
  ['', 'Conta Corrente'],
  ['', 'Posição'],
  ['', 'Data', 'Valor financeiro R$'],
  ['', serial('2026-12-06'), 1765.56],
  ['', 'Movimentações'],
  ['', 'Data', 'Descrição', 'Movimentação R$', 'Saldo conta investimentos R$'],
  ['', serial('2026-10-23'), 'Saldo Anterior', '', '-'],
  ['', serial('2026-10-23'), 'TRANSFERÊNCIA A CRÉDITO VIA PIX - FULANO DE TAL', 600, 600],
  ['', serial('2026-10-26'), 'TRANSFERÊNCIA A CRÉDITO VIA PIX - FULANO DE TAL', 1000, 1600],
  ['', serial('2026-10-26'), 'TRANSFERÊNCIA A CRÉDITO VIA PIX - FULANO DE TAL', 1000, 2600],
  ['', serial('2026-10-28'), 'LIQ BOLSA (Operacoes)- Pregão:26/10/2026', -1539.26, 1060.74],
  ['', serial('2026-10-28'), 'CONTA REMUNERADA - RESGATE REMUNERAÇÃO - BANCO BTG PACTUAL S.A.', 0.01, 1060.75],
  ['', serial('2026-11-17'), 'LIQ BOLSA (DEBITO MARGEM EM DINHEIRO DEPOSITO)', -102.55, 958.2],
  ['', serial('2026-11-17'), 'LIQ BOLSA (CREDITO MARGEM EM DINHEIRO RETIRADA)', 102.55, 1060.75],
  ['', serial('2026-11-26'), 'LIQ BOLSA (Operacoes)- Pregão:25/11/2026', 1004.79, 2065.54],
  ['', serial('2026-11-26'), 'ENVIO TRANSFERÊNCIA - FULANO DE TAL', -300, 1765.54],
  ['', serial('2026-12-06'), 'Saldo Final + Rendimento Provisionado de Saldo Remunerado', 0.02, 1765.56],
  ['', 'Total de Créditos', '', 2707.37, ''],
  ['', 'Total de Débitos', '', -1941.81, ''],
]

const WB: Workbook = {
  Capa: CAPA,
  Sumario: [['', 'Sumário']],
  'Renda Variavel': [['', 'Data', 'Transação', 'Código'], ['', serial('2026-10-26'), 'COMPRA', 'ABEV3']],
  'Conta Corrente': CONTA,
}

describe('cellToIsoDate', () => {
  it('serial do Excel, Date e texto dd/mm/aaaa', () => {
    expect(cellToIsoDate(serial('2026-10-23'))).toBe('2026-10-23')
    expect(cellToIsoDate(new Date(2026, 9, 23))).toBe('2026-10-23')
    expect(cellToIsoDate('23/10/2026')).toBe('2026-10-23')
    expect(cellToIsoDate('Total de Créditos')).toBe('')
  })
})

describe('detectNectonWorkbook', () => {
  it('reconhece pela capa + aba Conta Corrente', () => {
    expect(detectNectonWorkbook(WB)).toBe(true)
    expect(detectNectonWorkbook({ 'Conta Corrente': CONTA })).toBe(false)
    expect(detectNectonWorkbook({ Capa: CAPA, Planilha1: [['Data', 'Descrição', 'Valor']] })).toBe(false)
  })
})

describe('parseNectonWorkbook', () => {
  const rows = parseNectonWorkbook(WB)

  it('só a aba Conta Corrente, sem Saldo Anterior nem totais', () => {
    expect(rows).toHaveLength(10)
    expect(rows.filter(r => r.error)).toEqual([])
    expect(rows[0]).toMatchObject({ date: '2026-10-23', amount: 600, type: 'income', balance: 600 })
    expect(rows[3]).toMatchObject({ date: '2026-10-28', amount: -1539.26, type: 'expense' })
  })

  it('rendimento provisionado vem com aviso (desmarcado na prévia)', () => {
    const last = rows[rows.length - 1]
    expect(last.warning).toBe(NECTON_PROVISIONED_WARNING)
    expect(rows.slice(0, -1).every(r => !r.warning)).toBe(true)
  })

  it('coluna Saldo fecha (arquivo do mais antigo para o mais recente)', () => {
    expect(checkBalanceChain(rows)).toMatchObject({ ok: true, openingBalance: 0, closingBalance: 1765.56 })
  })

  it('ids sintéticos com a conta, únicos mesmo com Pix iguais no mesmo dia', () => {
    const ids = rows.map(r => r.bankTransactionId)
    expect(ids.every(id => id?.startsWith(`${NECTON_ID_PREFIX}1234567:`))).toBe(true)
    expect(new Set(ids).size).toBe(rows.length)
    expect(rows.every(r => r.hashSalt === r.bankTransactionId)).toBe(true)
  })

  it('lê uma planilha .xlsx de verdade (datas como serial, sem fuso)', () => {
    const book = XLSX.utils.book_new()
    for (const [name, aoa] of Object.entries(WB)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(aoa), name)
    const buf = XLSX.write(book, { type: 'array', bookType: 'xlsx' })
    const wb = XLSX.read(buf, { type: 'array' })
    const sheets: Workbook = Object.fromEntries(wb.SheetNames.map(n => [
      n, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: '' }),
    ]))
    expect(detectNectonWorkbook(sheets)).toBe(true)
    expect(parseNectonWorkbook(sheets).map(r => r.date)).toEqual(rows.map(r => r.date))
  })
})
