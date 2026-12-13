import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import {
  detectNectonWorkbook, parseNectonWorkbook, detectNectonPdf, parseNectonPdf, parseNectonPdfPosition, cellToIsoDate, classifyNectonMovement,
  NECTON_ID_PREFIX, NECTON_PROVISIONED_WARNING, RENDIMENTOS_CATEGORY, type Workbook,
} from './necton'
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

  it('Saldo Final sem valor ("-") não vira linha com erro', () => {
    const conta = CONTA.map(r => r[2] === 'Saldo Final + Rendimento Provisionado de Saldo Remunerado' ? ['', r[1], r[2], '-', 1765.54] : r)
    const out = parseNectonWorkbook({ ...WB, 'Conta Corrente': conta })
    expect(out).toHaveLength(9)
    expect(out.filter(r => r.error)).toEqual([])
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

describe('classifyNectonMovement', () => {
  it('liquidação de bolsa, margem e renda fixa são Aplicação/Resgate', () => {
    for (const d of [
      'LIQ BOLSA (Operacoes)- Pregão:26/10/2026',
      'LIQ BOLSA (DEBITO MARGEM EM DINHEIRO DEPOSITO)',
      'LIQ BOLSA (CREDITO MARGEM EM DINHEIRO RETIRADA)',
      'APLICAÇÃO CDB BANCO BTG PACTUAL',
      'RESGATE TESOURO SELIC 2029',
      'COMPRA FUNDO XYZ',
    ]) expect(classifyNectonMovement(d)).toBe('investment')
  })

  it('remuneração, dividendos e JCP são rendimento — mesmo com "resgate" na descrição', () => {
    for (const d of [
      'CONTA REMUNERADA - RESGATE REMUNERAÇÃO - BANCO BTG PACTUAL S.A.',
      'Saldo Final + Rendimento Provisionado de Saldo Remunerado',
      'DIVIDENDOS ITSA4',
      'JUROS S/CAPITAL BBAS3',
    ]) expect(classifyNectonMovement(d)).toBe('yield')
  })

  it('Pix e TED são transferência do próprio titular, mesmo com nome abreviado', () => {
    expect(classifyNectonMovement('TRANSFERÊNCIA A CRÉDITO VIA PIX - FULANO DE TAL')).toBe('own-transfer')
    expect(classifyNectonMovement('ENVIO TRANSFERÊNCIA - FULANO D TAL')).toBe('own-transfer')
    expect(classifyNectonMovement('TAXA DE CUSTODIA')).toBe('other')
  })
})

describe('parseNectonWorkbook — classificação', () => {
  const rows = parseNectonWorkbook(WB)
  const by = (re: RegExp) => rows.filter(r => re.test(r.description))

  it('LIQ BOLSA vira investimento, fora da detecção de transferência', () => {
    const liq = by(/^LIQ BOLSA/)
    expect(liq).toHaveLength(4)
    expect(liq.every(r => r.investment && r.noTransfer && !r.categoryHint)).toBe(true)
  })

  it('remuneração entra como receita em Rendimentos e nunca como transferência', () => {
    const rem = by(/CONTA REMUNERADA|Rendimento Provisionado/)
    expect(rem).toHaveLength(2)
    expect(rem.every(r => r.type === 'income' && r.categoryHint === RENDIMENTOS_CATEGORY && r.noTransfer && !r.investment)).toBe(true)
  })

  it('Pix do titular vem marcado como transferência própria (conta destino escolhida na prévia)', () => {
    const pix = by(/PIX|ENVIO TRANSFER/)
    expect(pix).toHaveLength(4)
    expect(pix.every(r => r.ownTransfer && !r.investment && !r.noTransfer && !r.categoryHint)).toBe(true)
  })
})

describe('parseNectonPdf', () => {
  // Trecho do texto do pdf-parse (TAB entre colunas; a fonte troca "a" por NUL).
  const N = '\u0000'
  const text = [
    `Extrato d${N} `, `Cont${N} Investimento`, `Cont${N} investimento 001234567`,
    'Renda variável - Movimentação - Ações',
    'Data \tTransação \tCódigo \tQtde. \tPreço R$ \tValor Bruto R$ \tCorretagem \tValor Líquido R$',
    '26/10/26 \tCOMPRA \tABEV3 \t100 \t15,34 \t1.534,00 \t5,26 \t1.539,26',
    '-- 5 of 12 --',
    `Extrato d${N}  Cont${N}  Investimento`,
    `Período de 01/10/26 ${N} 31/10/26`,
    `Cont${N} corrente - Movimentação`,
    `D${N}t${N} \tDescrição \tMovimentação R$ \tS${N}ldo cont${N} investimentos R$`,
    '01/10/26 \tSaldo Anterior \t-',
    '23/10/26 \tTRANSFERÊNCIA A CRÉDITO VIA PIX - FULANO \t600,00 \t600,00',
    '28/10/26 \tLIQ BOLSA (Operacoes)- Pregão:26/10/2026 \t-539,26 \t60,74',
    '28/10/26 \tCONTA REMUNERADA - RESGATE REMUNERAÇÃO - BANCO BTG PACTUAL S.A. \t0,01 \t60,75',
    '31/10/26 \tSaldo Final + Rendimento Provisionado de Saldo Remunerado \t- \t60,75',
    'Total de', 'Créditos 600,01',
    'Valores em trânsito - Renda Variável',
    '03/11/26 \tCOMPRA - XPBRL870 \t-565,59',
  ].join('\n')

  it('reconhece o PDF da conta investimento', () => {
    expect(detectNectonPdf(text)).toBe(true)
    expect(detectNectonPdf('Extrato de conta\nqualquer coisa')).toBe(false)
  })

  it('lê só a conta corrente, com as regras do XLSX', () => {
    const rows = parseNectonPdf(text)
    expect(rows.map(r => [r.date, r.amount])).toEqual([
      ['2026-10-23', 600],
      ['2026-10-28', -539.26],
      ['2026-10-28', 0.01],
    ])
    expect(rows[0].ownTransfer).toBe(true)
    expect(rows[1].investment).toBe(true)
    expect(rows[2].categoryHint).toBe('Rendimentos')
    expect(rows[0].bankTransactionId).toBe('necton:1234567:2026-10-23:60000:60000')
  })
})

describe('parseNectonPdfPosition', () => {
  const pdf = [
    'Extrato d\u0000 Cont\u0000 Investimento',
    'Sumário - Distribuição em 30/11/26',
    'Mercados \tSaldo Bruto R$ 31/10/26 \tSaldo Líquido R$ 31/10/26 2 \tSaldo Bruto R$ 30/11/26 \tSaldo Líquido R$ 30/11/26 1',
    'Rend\u0000 Variável \t7.654,00 \t7.654,00 \t8.693,47 \t8.693,47',
    'Cont\u0000 Corrente \t4.417,10 \t4.417,10 \t2.885,00 \t2.885,00',
    'Valores em Trânsito \t-890,26 \t-890,26 \t459,38 \t459,38',
    'Derivativos \t449,80 \t449,80 \t59,37 \t59,37',
    'Total \t11.630,64 \t11.630,64 \t12.097,22 \t12.097,22',
    'SAC: (11) 3292-1400',
  ].join('\n')

  it('soma a carteira do fim do período, sem a conta corrente', () => {
    const p = parseNectonPdfPosition(pdf)
    expect(p).toEqual({
      referenceDate: '2026-11-30',
      total: 9212.22,
      breakdown: [
        { label: 'Renda Variável', amount: 8693.47 },
        { label: 'Valores em Trânsito', amount: 459.38 },
        { label: 'Derivativos', amount: 59.37 },
      ],
      periodStart: '2026-10-31',
      startTotal: 11630.64,
      endTotal: 12097.22,
      netFlows: 0,
      inflows: 0,
    })
  })

  it('primeiro mês sem saldo anterior ("-") e PDF sem sumário', () => {
    const first = pdf.replace('7.654,00 \t7.654,00', '- \t-')
    expect(parseNectonPdfPosition(first)?.breakdown[0]).toEqual({ label: 'Renda Variável', amount: 8693.47 })
    expect(parseNectonPdfPosition('Extrato qualquer\nsem sumário')).toBeNull()
  })

  it('aportes e retiradas vêm dos Pix/TED da conta corrente', () => {
    const withMoves = pdf + '\n' + [
      'Conta corrente - Movimentação',
      '26/11/26\tENVIO TRANSFERÊNCIA - RAFAEL S CRUZ\t-500,00\t1.267,50',
      '27/11/26\tTRANSFERÊNCIA A CRÉDITO VIA PIX - RAFAEL SIQUEIRA CRUZ\t200,00\t1.467,50',
      '27/11/26\tLIQ BOLSA (Operacoes)- Pregão:26/11/2026\t489,87\t1.957,37',
      'Total de',
    ].join('\n')
    const p = parseNectonPdfPosition(withMoves)
    expect(p?.netFlows).toBe(-300)
    expect(p?.inflows).toBe(200)
  })
})
