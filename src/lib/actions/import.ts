'use server'

import { extractPdfText } from '@/lib/import/pdf-text'
import { detectMercadoPagoPdf, parseMercadoPagoPdf } from '@/lib/import/profiles/mercadopago'
import { detectNectonPdf, parseNectonPdf } from '@/lib/import/profiles/necton'
import { detectClearPdf, parseClearPdf } from '@/lib/import/profiles/clear'

export interface ParsedRow {
  date: string
  description: string
  amount: number
  type: 'income' | 'expense'
  raw?: string
  error?: string
  /** Identificador único da transação dado pelo banco — FITID do OFX/QFX ou
   *  "sicredi:<Identificador>" do CSV do Sicredi, ou id sintético dos perfis
   *  Santander, Necton e cartão BTG. Camada 1 de deduplicação. */
  bankTransactionId?: string
  /** Aviso não bloqueante: a linha vem desmarcada, mas o usuário pode marcá-la. */
  warning?: string
  /** Acrescentado ao import_hash (ver generateImportHash). Só os perfis
   *  de banco preenchem; nos demais formatos o hash fica como sempre foi. */
  hashSalt?: string
  /** Saldo após o lançamento, quando o extrato traz (só para conferência). */
  balance?: number | null
  /** Aplicação/Resgate (direção pelo sinal de amount): não é receita nem
   *  despesa. Preenchido pelo perfil do banco (ex.: Necton, LIQ BOLSA). */
  investment?: boolean
  /** Nome da categoria sugerida pelo perfil do banco (ex.: "Rendimentos"). */
  categoryHint?: string
  /** O perfil garante que não é transferência entre contas próprias. */
  noTransfer?: boolean
  /** O perfil garante que é transferência entre contas do próprio titular
   *  (corretora só movimenta para contas do mesmo CPF), mesmo sem o nome
   *  completo na descrição ("RAFAEL S CRUZ"). */
  ownTransfer?: boolean
}

// ─── PDF heuristics ───────────────────────────────────────────────────────────

const MONTH_MAP: Record<string, string> = {
  jan: '01', fev: '02', mar: '03', abr: '04', mai: '05', jun: '06',
  jul: '07', ago: '08', set: '09', out: '10', nov: '11', dez: '12',
}

// Matches BR amounts: 1.234,56 | -1.234,56 | 234,56 | 1234,56
const AMOUNT_RE = /-?\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)|-?\d{1,10},\d{2}(?!\d)/g

// Lines to skip (headers, totals, separators)
const SKIP_RE = /^(data|descrição|descriçao|valor|saldo|total|período|extrato|lançamento|banco|agencia|conta|cpf|cnpj|cliente|nome|período)/i

function parseDate(raw: string): string {
  raw = raw.trim()
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
    const [d, m, y] = raw.split('/')
    return `${y}-${m}-${d}`
  }
  if (/^\d{2}\/\d{2}\/\d{2}$/.test(raw)) {
    const [d, m, y] = raw.split('/')
    return `20${y}-${m}-${d}`
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  return ''
}

function extractTransactions(text: string): ParsedRow[] {
  const rows: ParsedRow[] = []
  const currentYear = new Date().getFullYear()

  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.length < 8) continue
    if (SKIP_RE.test(line)) continue

    let date = ''
    let rest = line

    // dd/mm/yyyy or dd/mm/yy at start
    const stdDate = line.match(/^(\d{2}\/\d{2}\/\d{2,4})/)
    if (stdDate) {
      date = parseDate(stdDate[1])
      rest = line.slice(stdDate[1].length).trim()
    }

    // yyyy-mm-dd at start
    if (!date) {
      const isoDate = line.match(/^(\d{4}-\d{2}-\d{2})/)
      if (isoDate) {
        date = isoDate[1]
        rest = line.slice(isoDate[1].length).trim()
      }
    }

    // dd Mon [yyyy] — e.g. "15 jan" or "15 jan 2024"
    if (!date) {
      const mthDate = line.match(/^(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)(?:\s+(\d{2,4}))?/i)
      if (mthDate) {
        const d = mthDate[1].padStart(2, '0')
        const m = MONTH_MAP[mthDate[2].toLowerCase()]
        const rawYear = mthDate[3]
        const y = rawYear
          ? (rawYear.length === 2 ? `20${rawYear}` : rawYear)
          : String(currentYear)
        date = `${y}-${m}-${d}`
        rest = line.slice(mthDate[0].length).trim()
      }
    }

    if (!date) continue

    // Find all amount-like strings in the rest of the line
    const amounts = Array.from(rest.matchAll(AMOUNT_RE))
    if (amounts.length === 0) continue

    // Use the last amount on the line (most likely the transaction value)
    const lastMatch = amounts[amounts.length - 1]
    const amountStr = lastMatch[0]
    const description = rest.slice(0, lastMatch.index).trim().replace(/\s+/g, ' ') || 'Transação'

    // Check for trailing minus (Itaú format: 234,56-)
    let amount = parseFloat(amountStr.replace(/\./g, '').replace(',', '.'))
    const afterAmount = rest.slice((lastMatch.index ?? 0) + amountStr.length).trim()
    if (afterAmount.startsWith('-')) amount = -Math.abs(amount)

    if (isNaN(amount) || amount === 0) continue

    rows.push({
      date,
      description,
      amount,
      type: amount >= 0 ? 'income' : 'expense',
      raw: line,
    })
  }

  return rows
}

// ─── Server action ────────────────────────────────────────────────────────────

export async function parsePDFAction(formData: FormData): Promise<ParsedRow[]> {
  const file = formData.get('file') as File | null
  if (!file) return []

  const buffer = Buffer.from(await file.arrayBuffer())

  let text: string
  try {
    text = await extractPdfText(buffer)
  } catch (err) {
    console.error('[parsePDFAction] falha ao ler PDF:', err)
    return [{ date: '', description: 'Erro ao ler PDF', amount: 0, type: 'expense', error: 'PDF ilegível, criptografado ou baseado em imagem.' }]
  }

  if (!text.trim()) {
    return [{ date: '', description: '', amount: 0, type: 'expense', error: 'PDF sem texto selecionável. Provavelmente é um PDF escaneado.' }]
  }

  // Perfis reconhecidos pelo layout; os demais vão para a heurística genérica.
  if (detectMercadoPagoPdf(text)) return parseMercadoPagoPdf(text)
  if (detectNectonPdf(text)) return parseNectonPdf(text)
  if (detectClearPdf(text)) return parseClearPdf(text)

  return extractTransactions(text)
}
