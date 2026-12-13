/**
 * Perfil do extrato da conta investimento Necton / BTG Pactual em XLSX.
 *
 * A planilha tem várias abas (Capa, Sumario, Renda Variavel, Conta Corrente,
 * Valores em Trânsito, Fale Conosco). Só a aba "Conta Corrente" tem o
 * dinheiro que entra e sai da conta:
 *
 *   Movimentações
 *   Data | Descrição | Movimentação R$ | Saldo conta investimentos R$
 *   23/10/2026 | Saldo Anterior | | -
 *   23/10/2026 | TRANSFERÊNCIA A CRÉDITO VIA PIX - FULANO | 600 | 600
 *   28/10/2026 | LIQ BOLSA (Operacoes)- Pregão:26/10/2026 | -7997,86 | 602,14
 *   ...
 *   06/12/2026 | Saldo Final + Rendimento Provisionado de Saldo Remunerado | 0,02 | 2509,35
 *   Total de Créditos | | 16708,56
 *
 *   - Datas como número de série do Excel (lidas sem fuso), Date ou texto.
 *   - "Saldo Anterior" é pulado; "Saldo Final + Rendimento Provisionado" é um
 *     rendimento ainda não creditado: entra desmarcado, com aviso.
 *   - Arquivo do mais antigo para o mais recente.
 *   - Classificação (ver classifyNectonMovement): liquidação de bolsa
 *     (compra/venda de ações, opções, ETF), margem, aplicação/resgate de
 *     renda fixa e fundos são Aplicação/Resgate — não são receita nem
 *     despesa. Remuneração da conta, dividendos, JCP e rendimentos são
 *     receita na categoria "Rendimentos" e nunca transferência (a descrição
 *     cita "BANCO BTG PACTUAL", que casava com o nome da conta BTG).
 *   - Sem id do lançamento: o id sintético usa a conta, data, valor e saldo
 *     após o lançamento (ver perfil Santander).
 *
 * Funções puras: recebem as abas já lidas como matriz de células
 * (XLSX.utils.sheet_to_json com header: 1, raw: true).
 */

import type { ParsedRow } from '@/lib/actions/import'
import { normalizeDate, tryParseAmount, normalizeCell, toCents, AMOUNT_NOT_RECOGNIZED } from '@/lib/import/csv'

export const NECTON_ID_PREFIX = 'necton:'
export const NECTON_PROVISIONED_WARNING = 'Rendimento provisionado, ainda não creditado na conta'

export const RENDIMENTOS_CATEGORY = 'Rendimentos'

export type NectonMovementKind = 'investment' | 'yield' | 'own-transfer' | 'other'

/** Pix/TED de entrada e saída: a corretora só movimenta para contas do mesmo titular. */
const OWN_TRANSFER_RE = /^(transfer[eê]ncia a cr[eé]dito|envio transfer[eê]ncia|transfer[eê]ncia enviada|ted\b|pix\b|resgate para conta)/i

const YIELD_RE = /conta remunerada|remunera[cç][aã]o|rendimento|dividend|juros s\/? ?capital|\bjcp\b/i
const INVESTMENT_RE = /^liq bolsa|margem|\b(aplica[cç][aã]o|resgate|compra|venda)\b|\b(cdb|lci|lca|cri|cra|tesouro|debenture|deb[eê]nture|fundo|fii|etf|coe)\b/i

/**
 * Natureza da movimentação pela descrição. Rendimento vem antes porque
 * "CONTA REMUNERADA - RESGATE REMUNERAÇÃO" também cita "resgate".
 */
export function classifyNectonMovement(description: string): NectonMovementKind {
  const d = (description ?? '').normalize('NFC')
  if (YIELD_RE.test(d)) return 'yield'
  if (OWN_TRANSFER_RE.test(d)) return 'own-transfer'
  if (INVESTMENT_RE.test(d)) return 'investment'
  return 'other'
}

export type SheetMatrix = unknown[][]
export type Workbook = Record<string, SheetMatrix>

const CASH_SHEET = 'conta corrente'

function cashSheet(wb: Workbook): SheetMatrix | null {
  const name = Object.keys(wb).find(n => normalizeCell(n) === CASH_SHEET)
  return name ? wb[name] : null
}

function findHeader(sheet: SheetMatrix): { row: number; date: number; desc: number; value: number; balance: number } | null {
  for (let r = 0; r < sheet.length; r++) {
    const cols = (sheet[r] ?? []).map(normalizeCell)
    const date = cols.indexOf('data')
    const desc = cols.indexOf('descricao')
    const value = cols.findIndex(c => c.startsWith('movimentacao'))
    const balance = cols.findIndex(c => c.startsWith('saldo'))
    if (date >= 0 && desc > date && value > desc) return { row: r, date, desc, value, balance }
  }
  return null
}

/** Aba "Conta Corrente" com o cabeçalho Data | Descrição | Movimentação R$. */
export function detectNectonWorkbook(wb: Workbook): boolean {
  const sheet = cashSheet(wb)
  if (!sheet || !findHeader(sheet)) return false
  // Capa da BTG/Necton: "Extrato da Conta Investimento".
  return Object.values(wb).some(s =>
    s.some(row => (row ?? []).some(c => normalizeCell(c).startsWith('extrato da conta investimento'))),
  )
}

/** Excel serial (sistema 1900) → yyyy-mm-dd, sem passar por fuso. */
function serialToIso(serial: number): string {
  const ms = Math.round(serial * 86400000) + Date.UTC(1899, 11, 30)
  const d = new Date(ms)
  return d.toISOString().slice(0, 10)
}

export function cellToIsoDate(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 20000 && v < 80000) return serialToIso(Math.floor(v))
  return normalizeDate(String(v ?? ''))
}

function cellToNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = String(v ?? '').trim()
  if (!s || s === '-') return null
  return tryParseAmount(s)
}

function accountNumber(wb: Workbook): string {
  for (const sheet of Object.values(wb)) {
    for (const row of sheet) {
      for (const c of row ?? []) {
        const m = String(c ?? '').match(/conta\s+controle\s*:\s*(\d+)/i)
        if (m) return m[1].replace(/^0+/, '') || m[1]
      }
    }
  }
  return 'conta'
}

export function parseNectonWorkbook(wb: Workbook): ParsedRow[] {
  const sheet = cashSheet(wb)
  const header = sheet && findHeader(sheet)
  if (!sheet || !header) return []
  const account = accountNumber(wb)
  const out: ParsedRow[] = []

  for (const row of sheet.slice(header.row + 1)) {
    const cells = row ?? []
    const rawDate = cells[header.date]
    const description = String(cells[header.desc] ?? '').replace(/\s+/g, ' ').trim()
    const rawValue = cells[header.value]
    if (cells.every(c => String(c ?? '').trim() === '')) continue
    // Fim da tabela: "Total de Créditos" / "Total de Débitos".
    if (/^total/i.test(String(rawDate ?? '').trim())) break
    if (/^saldo anterior/i.test(description)) continue

    const raw = cells.map(c => String(c ?? '')).join(' | ')
    const balance = header.balance >= 0 ? cellToNumber(cells[header.balance]) : null
    const date = cellToIsoDate(rawDate)
    if (!date) {
      out.push({ date: '', description, amount: 0, type: 'expense', raw, balance, error: `Data inválida: "${String(rawDate ?? '') || '(vazio)'}"` })
      continue
    }
    const amount = cellToNumber(rawValue)
    // "Saldo Final + Rendimento Provisionado" sem valor ("-") só informa o saldo: não é lançamento.
    if (amount === null && /^saldo final/i.test(description)) continue
    if (amount === null) {
      out.push({ date, description, amount: 0, type: 'expense', raw, balance, error: `${AMOUNT_NOT_RECOGNIZED}: "${String(rawValue ?? '')}" (${description})` })
      continue
    }
    const bankTransactionId = balance !== null
      ? `${NECTON_ID_PREFIX}${account}:${date}:${toCents(amount)}:${toCents(balance)}`
      : undefined
    const kind = classifyNectonMovement(description)
    out.push({
      date,
      description: description || 'Movimentação conta investimento',
      amount,
      type: amount >= 0 ? 'income' : 'expense',
      raw,
      balance,
      bankTransactionId,
      hashSalt: bankTransactionId,
      ...(/rendimento provisionado/i.test(description) ? { warning: NECTON_PROVISIONED_WARNING } : {}),
      ...(kind === 'investment' ? { investment: true, noTransfer: true } : {}),
      ...(kind === 'own-transfer' ? { ownTransfer: true } : {}),
      ...(kind === 'yield' && amount > 0 ? { categoryHint: RENDIMENTOS_CATEGORY, noTransfer: true } : {}),
    })
  }
  return out
}

// ─── PDF ──────────────────────────────────────────────────────────────────────
//
// O mesmo extrato em PDF traz, além da seção "Conta corrente - Movimentação",
// as tabelas de compra/venda de ações, opções e ETF. Essas NÃO são dinheiro
// entrando ou saindo da conta (o dinheiro sai uma vez, na linha "LIQ BOLSA"),
// e a heurística genérica de PDF as lia como receita/despesa. Aqui só a seção
// de conta corrente é lida, com as mesmas regras do XLSX.
//
// Texto do pdf-parse: colunas separadas por TAB; a fonte do PDF troca a letra
// "a" minúscula por NUL ("Cont\0 corrente"), por isso o texto é normalizado.

const PDF_SECTION_RE = /^conta corrente\s*-\s*movimenta[cç][aã]o/i
/** Títulos que encerram a seção (próximas seções do extrato). */
const PDF_SECTION_END_RE = /^(total de|valores em tr[aâ]nsito|renda vari[aá]vel|perfil de risco|disclaimers|conta corrente\s*-\s*posi)/i
/** Cabeçalho/rodapé repetidos a cada página. */
const PDF_PAGE_NOISE_RE = /^(--\s*\d+\s+of\s+\d+\s*--|sac:|extrato da\s+conta\s+investimento|per[ií]odo de|data\s+descri[cç][aã]o)/i

function cleanPdfText(text: string): string[] {
  return (text ?? '').replace(/\u0000/g, 'a').split(/\r?\n/).map(l => l.replace(/\s+$/, ''))
}

export function detectNectonPdf(text: string): boolean {
  const lines = cleanPdfText(text)
  return lines.some(l => /extrato da\s+conta\s+investimento/i.test(l.replace(/\s+/g, ' ')))
    && lines.some(l => PDF_SECTION_RE.test(l.trim()))
}

export function parseNectonPdf(text: string): ParsedRow[] {
  const lines = cleanPdfText(text)
  const account = lines.map(l => l.match(/conta\s+investimento\s+(\d{5,})/i)?.[1]).find(Boolean)
  const rows: unknown[][] = [['Data', 'Descrição', 'Movimentação R$', 'Saldo conta investimentos R$']]
  let inSection = false
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (PDF_SECTION_RE.test(line)) { inSection = true; continue }
    if (!inSection) continue
    if (PDF_PAGE_NOISE_RE.test(line)) continue
    if (PDF_SECTION_END_RE.test(line)) { inSection = false; continue }
    const cells = line.split('\t').map(c => c.trim())
    if (!/^\d{2}\/\d{2}\/\d{2,4}$/.test(cells[0] ?? '')) continue
    // "Saldo Final + Rendimento Provisionado" sem valor ("-") não é lançamento.
    if ((cells[2] ?? '-') === '-' || cells[2] === '') continue
    rows.push([cells[0], cells[1] ?? '', cells[2], cells[3] ?? ''])
  }
  const wb: Workbook = {
    Capa: [['Extrato da Conta Investimento'], [account ? `Conta controle: ${account}` : '']],
    'Conta Corrente': rows,
  }
  return parseNectonWorkbook(wb)
}

// ─── Posição da carteira (PDF) ────────────────────────────────────────────────
//
// O "Sumário - Distribuição em DD/MM/AA" traz, por mercado, o saldo no início
// e no fim do período: Renda Variável, Conta Corrente, Valores em Trânsito,
// Derivativos... A conta corrente já é o saldo da conta no app; o resto é a
// carteira, que entra no patrimônio.

export interface StatementPosition {
  /** Fim do período (yyyy-mm-dd). */
  referenceDate: string
  /** Soma das linhas fora a conta corrente. */
  total: number
  breakdown: { label: string; amount: number }[]
  /** Data do saldo de abertura do sumário (fim do mês anterior). */
  periodStart?: string
  /** Total da conta (caixa + carteira) na abertura e no fim do período. */
  startTotal?: number
  endTotal?: number
  /** Pix/TED entre contas próprias no período: + entrou, − saiu. */
  netFlows?: number
  /** Só as entradas (aportes), para a base da rentabilidade. */
  inflows?: number
}

const SUMMARY_RE = /^sum[aá]rio\s*-\s*distribui[cç][aã]o\s+em\s+(\d{2})\/(\d{2})\/(\d{2,4})/i

function brNumber(cell: string): number | null {
  const s = (cell ?? '').trim()
  if (!s || s === '-') return null
  const n = Number(s.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

export function parseNectonPdfPosition(text: string): StatementPosition | null {
  const lines = cleanPdfText(text).map(l => l.trim())
  const start = lines.findIndex(l => SUMMARY_RE.test(l))
  if (start < 0) return null
  const m = lines[start].match(SUMMARY_RE)!
  const year = m[3].length === 2 ? `20${m[3]}` : m[3]
  const referenceDate = `${year}-${m[2]}-${m[1]}`

  const breakdown: StatementPosition['breakdown'] = []
  let periodStart: string | undefined
  let startTotal: number | undefined
  let endTotal: number | undefined
  for (const line of lines.slice(start + 1, start + 30)) {
    const cells = line.split('\t').map(c => c.trim())
    const label = cells[0] ?? ''
    if (/^mercados$/i.test(label)) { // cabeçalho: "Saldo Bruto R$ 31/10/26" = abertura
      const d = (cells[1] ?? '').match(/(\d{2})\/(\d{2})\/(\d{2,4})/)
      if (d) periodStart = `${d[3].length === 2 ? `20${d[3]}` : d[3]}-${d[2]}-${d[1]}`
      continue
    }
    if (/^total$/i.test(label)) {
      startTotal = brNumber(cells[1] ?? '') ?? 0
      endTotal = brNumber(cells[3] ?? '') ?? undefined
      break
    }
    if (cells.length < 3) break
    // Colunas: mercado | bruto início | líquido início | bruto fim | líquido fim
    const end = brNumber(cells[3] ?? '') ?? brNumber(cells[cells.length - 2] ?? '')
    if (end === null) continue
    if (/^conta\s+corrente$/i.test(label)) continue
    breakdown.push({ label, amount: end })
  }
  if (breakdown.length === 0) return null
  const round = (n: number) => Math.round(n * 100) / 100
  const total = round(breakdown.reduce((s, b) => s + b.amount, 0))
  const flows = parseNectonPdf(text).filter(r => r.ownTransfer && !r.error)
  return {
    referenceDate, total, breakdown,
    periodStart, startTotal, endTotal,
    netFlows: round(flows.reduce((s, r) => s + r.amount, 0)),
    inflows: round(flows.filter(r => r.amount > 0).reduce((s, r) => s + r.amount, 0)),
  }
}
