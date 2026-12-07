/**
 * Perfil da fatura do cartão de crédito BTG em CSV.
 *
 *   ;Fatura Cartão de Crédito;;;;;Outubro/2026;
 *   ;Período de Compras;;28/08 até 01/10;;Lançamentos Nacionais;;RR$ 424,71
 *   ;Vencimento;;05/10;;...
 *   ...
 *   ;Data;Descrição;;Valor;Tipo de compra;Código de autorização;Final Cartão
 *   ;24/09;Objetiva;;RR$ 32,99 ;Compra à vista;2GOMD6;8275
 *   ;30/09;Fleury (1/2);;RR$ 285,96 ;Parcela sem juros;VWSQBJ;8275
 *
 *   - Separador ";", primeira coluna sempre vazia, valores com "RR$".
 *   - Valor positivo é compra/despesa; negativo (estorno, crédito,
 *     pagamento) entra como receita na conta do cartão.
 *   - Data sem ano: o ano vem do mês da fatura e do vencimento — uma compra
 *     com dia/mês depois do vencimento é do ano anterior (fatura de janeiro
 *     com compras de dezembro).
 *   - Parcela k/n com k > 1 que chega com a data da compra original (antes
 *     do período da fatura) é lançada k-1 meses depois, para cair no mês da
 *     fatura em que foi cobrada e não colidir com a parcela anterior.
 *   - Id: final do cartão + código de autorização + parcela. O código se
 *     repete em todas as parcelas, a parcela não.
 */

import type { ParsedRow } from '@/lib/actions/import'
import { tryParseAmount, parseCsvRecords, normalizeCell, toCents, AMOUNT_NOT_RECOGNIZED } from '@/lib/import/csv'

export const BTG_CARD_ID_PREFIX = 'btg-cartao:'

const MONTHS: Record<string, number> = {
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
}

const INSTALLMENT_RE = /\((\d{1,2})\s*\/\s*(\d{1,2})\)\s*$/

interface DayMonth { d: number; m: number }
interface Ymd { y: number; m: number; d: number }

/** Registros sem a primeira coluna (sempre vazia) e sem as colunas vazias do fim. */
function records(content: string): string[][] {
  return parseCsvRecords(content, ';').map(rec => {
    const r = rec[0] === '' ? rec.slice(1) : rec
    let end = r.length
    while (end > 0 && r[end - 1] === '') end--
    return r.slice(0, end)
  })
}

function headerIndex(recs: string[][]): number {
  return recs.findIndex(r => {
    const c = r.map(normalizeCell)
    return c[0] === 'data' && c[1] === 'descricao' && c.includes('valor') && c.includes('codigo de autorizacao')
  })
}

export function detectBtgCardCsv(content: string): boolean {
  const recs = records(content)
  const hasTitle = recs.some(r => r.some(c => normalizeCell(c) === 'fatura cartao de credito'))
  return hasTitle && headerIndex(recs) >= 0
}

/** "RR$ 1.234,56 ", "-RR$ 5,00", "RR$ -5,00" → número. */
export function parseBtgAmount(cell: string): number | null {
  const s = (cell ?? '').replace(/R*\$/gi, '').trim()
  if (!s) return null
  return tryParseAmount(s)
}

function parseDayMonth(s: string): DayMonth | null {
  const m = (s ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})$/)
  if (!m) return null
  const d = Number(m[1]); const mo = Number(m[2])
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null
  return { d, m: mo }
}

const iso = ({ y, m, d }: Ymd) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const cmpDM = (a: DayMonth, b: DayMonth) => (a.m - b.m) || (a.d - b.d)

function addMonths({ y, m, d }: Ymd, k: number): Ymd {
  const total = y * 12 + (m - 1) + k
  const ny = Math.floor(total / 12); const nm = (total % 12) + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return { y: ny, m: nm, d: Math.min(d, last) }
}

interface InvoiceMeta {
  /** Vencimento com ano. */
  due: Ymd | null
  periodStart: Ymd | null
  periodEnd: Ymd | null
}

/** Ano para um dia/mês que não pode passar de `limit`. */
function withYear(dm: DayMonth, limit: Ymd): Ymd {
  return { y: cmpDM(dm, limit) <= 0 ? limit.y : limit.y - 1, m: dm.m, d: dm.d }
}

function readMeta(recs: string[][]): InvoiceMeta {
  const find = (key: string) => recs.find(r => normalizeCell(r[0]) === key)
  const title = recs.find(r => r.some(c => normalizeCell(c) === 'fatura cartao de credito'))
  const label = (title ?? []).map(c => c.trim()).find(c => /^[A-Za-zçÇ]+\/\d{4}$/.test(c)) ?? ''
  const [monthName, yearStr] = label.split('/')
  const invMonth = MONTHS[normalizeCell(monthName)]
  const invYear = Number(yearStr)

  const dueDM = parseDayMonth(find('vencimento')?.find((c, i) => i > 0 && c.trim() !== '') ?? '')
  let due: Ymd | null = null
  if (invMonth && invYear) {
    const dm = dueDM ?? { d: 28, m: invMonth }
    // Vencimento em janeiro de fatura "Dezembro" não acontece; o inverso
    // (fatura de janeiro com vencimento 05/01) fica no ano da fatura.
    due = { y: dm.m < invMonth - 6 ? invYear + 1 : dm.m > invMonth + 6 ? invYear - 1 : invYear, m: dm.m, d: dm.d }
  }

  let periodStart: Ymd | null = null
  let periodEnd: Ymd | null = null
  const periodCell = find('periodo de compras')?.find((c, i) => i > 0 && c.trim() !== '') ?? ''
  const pm = periodCell.match(/(\d{1,2}\/\d{1,2})\s*(?:ate|até|a|-)\s*(\d{1,2}\/\d{1,2})/i)
  if (pm && due) {
    const s = parseDayMonth(pm[1]); const e = parseDayMonth(pm[2])
    if (s && e) {
      periodEnd = withYear(e, due)
      periodStart = withYear(s, periodEnd)
    }
  }
  return { due, periodStart, periodEnd }
}

export function parseBtgCardCsv(content: string, today: Date = new Date()): ParsedRow[] {
  const recs = records(content)
  const h = headerIndex(recs)
  if (h < 0) return []
  const cols = recs[h].map(normalizeCell)
  const ix = {
    date: 0,
    desc: 1,
    value: cols.indexOf('valor'),
    kind: cols.indexOf('tipo de compra'),
    code: cols.indexOf('codigo de autorizacao'),
    card: cols.indexOf('final cartao'),
  }
  const meta = readMeta(recs)
  const fallbackLimit: Ymd = { y: today.getFullYear(), m: today.getMonth() + 1, d: today.getDate() }
  const limit = meta.due ?? fallbackLimit

  const out: ParsedRow[] = []
  for (const rec of recs.slice(h + 1)) {
    if (!rec.some(c => c.trim() !== '')) continue
    const cell = (i: number) => (i >= 0 ? rec[i] ?? '' : '').trim()
    const rawDate = cell(ix.date)
    const description = cell(ix.desc).replace(/\s+/g, ' ')
    const raw = rec.join(';')
    // Fim da tabela de lançamentos (linhas de total/rodapé sem data).
    const dm = parseDayMonth(rawDate)
    if (!dm) {
      if (!description && !cell(ix.value)) continue
      if (/^total/i.test(rawDate) || /^total/i.test(description)) continue
      out.push({ date: '', description: description || raw, amount: 0, type: 'expense', raw, error: `Data inválida: "${rawDate || '(vazio)'}"` })
      continue
    }

    let date = withYear(dm, limit)
    const inst = description.match(INSTALLMENT_RE)
    const k = inst ? Number(inst[1]) : 1
    const n = inst ? Number(inst[2]) : 1
    if (k > 1 && meta.periodStart && iso(date) < iso(meta.periodStart)) {
      date = addMonths(date, k - 1)
      if (iso(date) < iso(meta.periodStart) || (meta.periodEnd && iso(date) > iso(meta.periodEnd))) date = meta.periodStart
    }

    const valueCell = cell(ix.value)
    const value = parseBtgAmount(valueCell)
    if (value === null) {
      out.push({ date: iso(date), description, amount: 0, type: 'expense', raw, error: `${AMOUNT_NOT_RECOGNIZED}: "${valueCell}" (${description})` })
      continue
    }
    // Na fatura, valor positivo é gasto.
    const amount = -value
    const code = cell(ix.code)
    const card = cell(ix.card)
    const bankTransactionId = code
      ? `${BTG_CARD_ID_PREFIX}${card || 'x'}:${code}:${k}/${n}:${toCents(Math.abs(value))}`
      : undefined
    out.push({
      date: iso(date),
      description: description || 'Compra cartão BTG',
      amount,
      type: amount >= 0 ? 'income' : 'expense',
      raw,
      bankTransactionId,
      hashSalt: bankTransactionId,
    })
  }
  return out
}

/**
 * "Total de compras e despesas" do cabeçalho, para conferir com a soma das
 * despesas lidas (não inclui créditos, juros nem saldo anterior).
 */
export function btgCardPurchasesTotal(content: string): number | null {
  for (const r of records(content)) {
    const i = r.findIndex(c => normalizeCell(c) === 'total de compras e despesas')
    if (i >= 0) {
      const v = r.slice(i + 1).find(c => c.trim() !== '')
      return v ? parseBtgAmount(v) : null
    }
  }
  return null
}
