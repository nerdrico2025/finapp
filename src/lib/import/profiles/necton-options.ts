/**
 * Operações com opções no extrato da conta investimento Necton / BTG.
 *
 * O extrato (PDF mensal e o .xlsx, inclusive o parcial do mês corrente) traz,
 * além da conta corrente:
 *
 *   Movimentação > Opções
 *   Data | Transação | Tipo | Código | Data Exercício | Prêmio de Mercado R$ |
 *   Qtde. de Contratos | Prêmio Pago/Recebido R$ | Valor Financeiro Bruto R$ |
 *   Corretagem e Emolumentos R$
 *   04/11/26 | COMPRA | Call | VAMOE301 | 21/05/27 | 0,38 | 2.000 | 765,81 | 760,00 | -0,72
 *   05/11/26 | VENDA  | Put  | WEGEX48  | 18/12/26 | 1,11 | -100  | -106,05 | -111,00 | -0,10
 *   30/10/26 | VENCIMENTO DA OPCAO | Call | BOVAJ173W5 | 30/10/26 | - | -1 | - | - | -
 *
 *   Posição > Opções (fim do período)
 *   Código | Ativo Ref. | Qtde. | Preço Exercício R$ | Data Exercício | Tipo | Posição | Prêmio Mercado R$ | ...
 *   CEABS107 | CEAB3 | -400 | 10,75 | 16/07/27 | Put | vendida | 2,13 | -851,58 | -
 *
 * Sinais: Bruto e Pago/Recebido são positivos quando o dinheiro sai (compra) e
 * negativos quando entra (venda). Pago/Recebido já inclui todas as taxas, então
 * taxas = Pago/Recebido − Bruto (sempre ≥ 0), e o prêmio por opção é
 * |Bruto| ÷ quantidade. O strike só aparece na tabela de posição.
 *
 * Funções puras. O PDF chega como texto do pdf-parse (colunas separadas por
 * TAB, mas nem sempre: a linha é lida por expressão regular, não por coluna).
 */

import { normalizeCell } from '@/lib/import/csv'
import { cellToIsoDate, type Workbook } from '@/lib/import/profiles/necton'

export type OptionMoveKind = 'buy' | 'sell' | 'expiry' | 'exercise'

export interface StatementOptionMove {
  date: string
  kind: OptionMoveKind
  optionType: 'call' | 'put' | null
  series: string
  expirationDate: string | null
  /** Prêmio por opção (null em vencimento/exercício). */
  premium: number | null
  /** Quantidade de opções, sempre positiva. */
  quantity: number
  /** Todas as taxas da linha, em R$. */
  fees: number
  /** Id estável da linha: igual no PDF e no .xlsx do mesmo período. */
  key: string
}

export interface StatementOptionPosition {
  series: string
  underlying: string | null
  /** + titular, − lançador. */
  quantity: number
  strike: number | null
  expirationDate: string | null
  optionType: 'call' | 'put' | null
  marketPremium: number | null
}

export interface StatementOptions {
  /** Fim do período do extrato (yyyy-mm-dd); a posição vale nessa data. */
  referenceDate: string | null
  moves: StatementOptionMove[]
  positions: StatementOptionPosition[]
}

export const NECTON_OPTION_KEY_PREFIX = 'necton-opt:'

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = String(v ?? '').trim()
  if (!s || s === '-') return null
  const n = Number(s.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

function kindOf(transaction: string, quantity: number | null): OptionMoveKind | null {
  const t = normalizeCell(transaction)
  if (t.startsWith('compra')) return 'buy'
  if (t.startsWith('venda')) return 'sell'
  if (t.includes('vencimento')) return 'expiry'
  if (t.includes('exerc')) return 'exercise'
  // Transação desconhecida: o sinal da quantidade diz o lado.
  if (quantity != null && quantity !== 0) return quantity > 0 ? 'buy' : 'sell'
  return null
}

function typeOf(v: unknown): 'call' | 'put' | null {
  const t = normalizeCell(v)
  return t === 'call' ? 'call' : t === 'put' ? 'put' : null
}

interface RawMove {
  date: string
  transaction: string
  type: unknown
  series: string
  expiration: unknown
  marketPremium: unknown
  quantity: unknown
  net: unknown
  gross: unknown
}

function buildMove(raw: RawMove): Omit<StatementOptionMove, 'key'> | null {
  const series = raw.series.trim().toUpperCase()
  if (!raw.date || !/^[A-Z0-9]{5,12}$/.test(series)) return null
  const qty = num(raw.quantity)
  const kind = kindOf(raw.transaction, qty)
  if (!kind || qty == null || qty === 0) return null
  const quantity = Math.abs(qty)
  const gross = num(raw.gross)
  const net = num(raw.net)
  let premium: number | null = null
  let fees = 0
  if (kind === 'buy' || kind === 'sell') {
    premium = gross != null ? Math.abs(gross) / quantity : num(raw.marketPremium)
    if (premium == null) return null
    premium = Math.round(premium * 1e6) / 1e6
    if (gross != null && net != null) fees = Math.max(0, round2(net - gross))
  }
  return {
    date: raw.date,
    kind,
    optionType: typeOf(raw.type),
    series,
    expirationDate: cellToIsoDate(raw.expiration) || null,
    premium,
    quantity,
    fees,
  }
}

/** Ids estáveis; linhas idênticas no mesmo arquivo ganham #2, #3... */
function withKeys(moves: Omit<StatementOptionMove, 'key'>[]): StatementOptionMove[] {
  const seen = new Map<string, number>()
  return moves.map(m => {
    const cash = m.premium == null ? 0 : Math.round((m.premium * m.quantity + (m.kind === 'buy' ? m.fees : -m.fees)) * 100)
    const base = `${NECTON_OPTION_KEY_PREFIX}${m.date}:${m.series}:${m.kind}:${m.quantity}:${cash}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...m, key: n === 1 ? base : `${base}#${n}` }
  })
}

function periodEnd(text: string): string | null {
  const m = text.match(/per[ií]odo\s+de\s+\d{2}\/\d{2}\/\d{2,4}\s+(?:a\s+)?(\d{2}\/\d{2}\/\d{2,4})/i)
  return m ? cellToIsoDate(m[1]) || null : null
}

// ─── XLSX ─────────────────────────────────────────────────────────────────────

function findSheet(wb: Workbook, normalized: string) {
  const name = Object.keys(wb).find(n => normalizeCell(n) === normalized)
  return name ? wb[name] : null
}

export function parseNectonOptionsWorkbook(wb: Workbook): StatementOptions {
  let referenceDate: string | null = null
  for (const sheet of Object.values(wb)) {
    for (const row of sheet) {
      for (const c of row ?? []) {
        if (!referenceDate && typeof c === 'string') referenceDate = periodEnd(c)
      }
    }
    if (referenceDate) break
  }

  const sheet = findSheet(wb, 'renda variavel') ?? []
  const moves: Omit<StatementOptionMove, 'key'>[] = []
  const positions: StatementOptionPosition[] = []
  let section: 'moves' | 'positions' | null = null
  let col: Record<string, number> = {}

  for (const row of sheet) {
    const cells = (row ?? []).map(c => (typeof c === 'string' ? c.trim() : c))
    const first = normalizeCell(cells.find(c => c !== '' && c != null) ?? '')
    if (/^(posicao|movimentacao)\s*>/.test(first)) {
      section = first.endsWith('opcoes') ? (first.startsWith('posicao') ? 'positions' : 'moves') : null
      col = {}
      continue
    }
    if (!section) continue
    const norm = cells.map(normalizeCell)
    if (norm.includes('codigo') && (norm.includes('data') || norm.includes('ativo ref.'))) {
      col = {}
      norm.forEach((h, i) => { if (h) col[h] = i })
      continue
    }
    const at = (prefix: string) => {
      const k = Object.keys(col).find(h => h.startsWith(prefix))
      return k === undefined ? undefined : cells[col[k]]
    }
    if (section === 'moves') {
      const date = cellToIsoDate(at('data') ?? '')
      if (!date) continue
      const m = buildMove({
        date,
        transaction: String(at('transacao') ?? ''),
        type: at('tipo'),
        series: String(at('codigo') ?? ''),
        expiration: at('data exercicio'),
        marketPremium: at('premio de mercado'),
        quantity: at('qtde'),
        net: at('premio pago'),
        gross: at('valor financeiro bruto'),
      })
      if (m) moves.push(m)
    } else {
      const series = String(at('codigo') ?? '').trim().toUpperCase()
      const quantity = num(at('qtde'))
      if (!/^[A-Z0-9]{5,12}$/.test(series) || quantity == null) continue
      positions.push({
        series,
        underlying: String(at('ativo ref') ?? '').trim() || null,
        quantity,
        strike: num(at('preco exercicio')),
        expirationDate: cellToIsoDate(at('data exercicio') ?? '') || null,
        optionType: typeOf(at('tipo')),
        marketPremium: num(at('premio mercado')),
      })
    }
  }
  return { referenceDate, moves: withKeys(moves), positions }
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

const PDF_SECTION_RE = /^renda vari[aá]vel\s*-\s*(posi[cç][aã]o|movimenta[cç][aã]o)\s*-\s*(.+)$/i
const PDF_OTHER_SECTION_RE = /^(conta corrente|valores em tr[aâ]nsito|sum[aá]rio)\b/i
const D = String.raw`\d{2}\/\d{2}\/\d{2,4}`
const N = String.raw`-?[\d.]+(?:,\d+)?|-`
const PDF_MOVE_RE = new RegExp(
  String.raw`^(${D})\s+(.+?)\s+(Call|Put)\s+([A-Z0-9]{5,12})\s+(${D})\s+(${N})\s+(${N})\s+(${N})\s+(${N})(?:\s+(${N}))?\s*$`, 'i')
const PDF_POSITION_RE = new RegExp(
  String.raw`^([A-Z0-9]{5,12})\s+(\S+)\s+(${N})\s+(${N})\s+(${D})\s+(Call|Put)\s+(\S+)\s+(${N})\s+(${N})(?:\s+(${N}))?\s*$`, 'i')

export function parseNectonOptionsPdf(text: string): StatementOptions {
  const lines = (text ?? '').replace(/\u0000/g, 'a').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim())
  const referenceDate = lines.map(periodEnd).find(Boolean) ?? null
  const moves: Omit<StatementOptionMove, 'key'>[] = []
  const positions: StatementOptionPosition[] = []
  let section: 'moves' | 'positions' | null = null
  for (const line of lines) {
    const s = line.match(PDF_SECTION_RE)
    if (s) {
      const isOptions = /^op[cç][oõ]es$/i.test(s[2].trim())
      section = isOptions ? (/^posi/i.test(s[1]) ? 'positions' : 'moves') : null
      continue
    }
    if (PDF_OTHER_SECTION_RE.test(line)) { section = null; continue }
    if (section === 'moves') {
      const m = line.match(PDF_MOVE_RE)
      if (!m) continue
      const move = buildMove({
        date: cellToIsoDate(m[1]),
        transaction: m[2],
        type: m[3],
        series: m[4],
        expiration: m[5],
        marketPremium: m[6],
        quantity: m[7],
        net: m[8],
        gross: m[9],
      })
      if (move) moves.push(move)
    } else if (section === 'positions') {
      const m = line.match(PDF_POSITION_RE)
      if (!m) continue
      const quantity = num(m[3])
      if (quantity == null) continue
      positions.push({
        series: m[1].toUpperCase(),
        underlying: m[2] || null,
        quantity,
        strike: num(m[4]),
        expirationDate: cellToIsoDate(m[5]) || null,
        optionType: typeOf(m[6]),
        marketPremium: num(m[8]),
      })
    }
  }
  return { referenceDate, moves: withKeys(moves), positions }
}

/**
 * Ativo-objeto (o "ticker" da operação) a partir do "Ativo Ref." da posição
 * (VALEON → VALE3, BRADPN → BBDC4 não dá: usa a raiz da série) ou da raiz.
 */
const UNIT_ROOTS = new Set(['BOVA', 'KLBN', 'BPAC', 'TAEE', 'SANB', 'ALUP', 'SAPR', 'IVVB', 'SMAL', 'ENGI', 'ENEV'])
const PN_ROOTS: Record<string, string> = { PETR: 'PETR4', BBDC: 'BBDC4', ITUB: 'ITUB4', GGBR: 'GGBR4', ITSA: 'ITSA4', GOAU: 'GOAU4', CMIG: 'CMIG4', USIM: 'USIM5' }

export function underlyingFor(series: string, ref: string | null | undefined): string {
  const root = series.slice(0, 4).toUpperCase()
  const r = (ref ?? '').trim().toUpperCase()
  if (/^[A-Z]{4}\d{1,2}$/.test(r)) return r
  if (/ON$/.test(r)) return `${root}3`
  if (/PN$/.test(r)) return `${root}4`
  if (/UNT|11$/.test(r)) return `${root}11`
  if (UNIT_ROOTS.has(root)) return `${root}11`
  return PN_ROOTS[root] ?? `${root}3`
}
