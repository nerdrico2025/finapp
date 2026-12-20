import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseNectonOptionsPdf, parseNectonOptionsWorkbook, underlyingFor } from './necton-options'
import type { Workbook } from './necton'

/** Texto do pdf-parse das páginas de opções de extratos reais (out e nov/26). */
const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../__fixtures__/${name}`, import.meta.url)), 'utf8')
const OUT = fixture('necton-opcoes-out.txt')
const NOV = fixture('necton-opcoes-nov.txt')

const serial = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000

describe('parseNectonOptionsPdf', () => {
  it('lê as movimentações de opções, com taxas = pago/recebido − bruto', () => {
    const { moves, referenceDate } = parseNectonOptionsPdf(OUT)
    expect(referenceDate).toBe('2026-10-31')
    expect(moves.map(m => [m.date, m.kind, m.series, m.quantity])).toEqual([
      ['2026-10-28', 'sell', 'BOVAK177', 1],
      ['2026-10-28', 'buy', 'BOVAJ173W5', 1],
      ['2026-10-28', 'sell', 'BOVAW158', 1],
      ['2026-10-30', 'expiry', 'BOVAJ173W5', 1],
      ['2026-10-30', 'buy', 'XPBRL870', 200],
      ['2026-10-30', 'buy', 'ALOSL292', 1000],
    ])
    const alos = moves[5]
    expect(alos.premium).toBeCloseTo(0.32, 6)
    expect(alos.fees).toBeCloseTo(4.67, 2)
    expect(alos.optionType).toBe('call')
    expect(alos.expirationDate).toBe('2026-12-18')
    // Venda de 1 opção que custou mais em taxa do que rendeu de prêmio.
    expect(moves[0].premium).toBeCloseTo(1.44, 6)
    expect(moves[0].fees).toBeCloseTo(4.81, 2)
    expect(moves[3].premium).toBeNull()
  })

  it('lê a posição em aberto com strike, ativo e prêmio de mercado', () => {
    const { positions } = parseNectonOptionsPdf(OUT)
    expect(positions).toEqual([
      { series: 'ALOSL292', underlying: 'ALOS3', quantity: 1000, strike: 26.71, expirationDate: '2026-12-18', optionType: 'call', marketPremium: 0.16 },
      { series: 'BOVAK177', underlying: 'BOVA11', quantity: -1, strike: 177, expirationDate: '2026-11-19', optionType: 'call', marketPremium: 0.72 },
      { series: 'BOVAW158', underlying: 'BOVA11', quantity: -1, strike: 158, expirationDate: '2026-11-19', optionType: 'put', marketPremium: 0.86 },
      { series: 'XPBRL870', underlying: 'XPBR31', quantity: 200, strike: 86.05, expirationDate: '2026-12-18', optionType: 'call', marketPremium: 1.48 },
    ])
  })

  it('extrato com várias páginas: todas as 22 linhas de novembro, nenhuma de outra seção', () => {
    const { moves, positions, referenceDate } = parseNectonOptionsPdf(NOV)
    expect(referenceDate).toBe('2026-11-30')
    expect(moves).toHaveLength(22)
    expect(positions.map(p => p.series)).toEqual(['CEABS107', 'VALEJ836', 'VAMOB281', 'VAMOQ301'])
    const bought = moves.filter(m => m.kind === 'buy').reduce((s, m) => s + m.premium! * m.quantity, 0)
    expect(bought).toBeCloseTo(3072.95, 2) // "Total de Compras" (valor bruto)
    expect(new Set(moves.map(m => m.key)).size).toBe(22)
  })
})

describe('parseNectonOptionsWorkbook', () => {
  const wb: Workbook = {
    Capa: [['Extrato da Conta Investimento'], ['Período de 01/12/26 a 12/12/26']],
    'Renda Variavel': [
      ['Renda Variável'],
      ['Movimentação'],
      ['Movimentação > Ações'],
      ['Data', 'Transação', 'Código', 'Qtde.', 'Preço R$', 'Valor Bruto R$', 'Corretagem e Emolumentos R$', 'Valor Líquido R$'],
      [serial('2026-10-26'), 'COMPRA', 'ABEV3', 100, 15.34, 1534, 5.26, 1539.26],
      ['Posição'],
      ['Posição > Opções'],
      ['Código', 'Ativo Ref.', 'Qtde.', 'Preço Exercício R$', 'Data Exercício R$', 'Tipo', 'Posição', 'Prêmio Mercado R$', 'Valor de Mercado R$', 'Preço de Prêmio R$'],
      ['CEABS107', 'CEAB3', -700, 10.75, serial('2027-07-16'), 'Put', 'vendida', 3.09, -2160.05, '-'],
      ['Total em Opções R$', '', '', '', '', '', '', '', -1754.85, ''],
      ['Movimentação'],
      ['Movimentação > Opções'],
      ['Data', 'Transação', 'Tipo', 'Código', 'Data Exercício', 'Prêmio de Mercado R$', 'Qtde. de Contratos', 'Prêmio Pago/Recebido R$', 'Valor Financeiro Bruto R$', 'Corretagem e Emolumentos R$'],
      [serial('2026-12-07'), 'VENDA', 'Put', 'CEABS107', serial('2027-07-16'), 2.5, -1000, -2491.79, -2500, -2.45],
      [serial('2026-12-10'), 'COMPRA', 'Put', 'CEABS107', serial('2027-07-16'), 3.14, 700, 2205.24, 2198, -2.15],
      [serial('2026-12-11'), 'VENCIMENTO DA OPCAO', 'Put', 'BPACX540W2', serial('2026-12-11'), '-', 200, '-', '-', '-'],
      ['Total de Compras', '', '', '', '', '', '', '', 5649, ''],
      ['Posição > Garantias'],
      ['Código', 'Nome Ativo', 'Quantidade', 'Preço Fechamento R$', 'Saldo Bruto R$', 'Motivo'],
      ['BPAC11', 'BTGP BANCO  UNT     N2', 30, 54.82, 1644.6, 'COBERTURA CBLC'],
    ],
  }

  it('lê movimentos e posição da aba Renda Variavel, sem as ações', () => {
    const { moves, positions, referenceDate } = parseNectonOptionsWorkbook(wb)
    expect(referenceDate).toBe('2026-12-12')
    expect(moves.map(m => [m.date, m.kind, m.series, m.quantity, m.premium, m.fees])).toEqual([
      ['2026-12-07', 'sell', 'CEABS107', 1000, 2.5, 8.21],
      ['2026-12-10', 'buy', 'CEABS107', 700, 3.14, 7.24],
      ['2026-12-11', 'expiry', 'BPACX540W2', 200, null, 0],
    ])
    expect(positions).toEqual([
      { series: 'CEABS107', underlying: 'CEAB3', quantity: -700, strike: 10.75, expirationDate: '2027-07-16', optionType: 'put', marketPremium: 3.09 },
    ])
  })

  it('a mesma linha tem o mesmo id no PDF e no .xlsx', () => {
    const xlsx = parseNectonOptionsWorkbook({
      'Renda Variavel': [
        ['Movimentação > Opções'],
        ['Data', 'Transação', 'Tipo', 'Código', 'Data Exercício', 'Prêmio de Mercado R$', 'Qtde. de Contratos', 'Prêmio Pago/Recebido R$', 'Valor Financeiro Bruto R$', 'Corretagem e Emolumentos R$'],
        [serial('2026-10-30'), 'COMPRA', 'Call', 'ALOSL292', serial('2026-12-18'), 0.32, 1000, 324.67, 320, -0.3],
      ],
    })
    const pdf = parseNectonOptionsPdf(OUT).moves.find(m => m.series === 'ALOSL292')!
    expect(xlsx.moves[0].key).toBe(pdf.key)
  })
})

describe('underlyingFor', () => {
  it('usa o ativo da posição ou a raiz da série', () => {
    expect(underlyingFor('ALOSL292', 'ALOS3')).toBe('ALOS3')
    expect(underlyingFor('VALEJ836', 'VALEON')).toBe('VALE3')
    expect(underlyingFor('BBDCA165', 'BRADPN')).toBe('BBDC4')
    expect(underlyingFor('BOVAK177', null)).toBe('BOVA11')
    expect(underlyingFor('PETRA100', null)).toBe('PETR4')
    expect(underlyingFor('WEGEX48', null)).toBe('WEGE3')
  })
})
