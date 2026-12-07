/**
 * Perfil do extrato de conta do Mercado Pago (Mercado Livre) em PDF.
 *
 * Texto como sai do pdf-parse (uma linha por linha visual do PDF):
 *
 *   EXTRATO DE CONTA
 *   Fulano de Tal
 *   CPF/CNPJ: 00000000000 1 12345678901	Agência: Conta:
 *   ...
 *   DETALHE DOS MOVIMENTOS
 *   Data Descrição ID da operação Valor Saldo
 *   01-10-2026 Rendimentos 1750871493803 R$ 0,01 R$ 28,20
 *   07-10-2026 Pix enviado Fulano de
 *   Tal 182899190288 R$ -428,00 R$ 0,25
 *   Dinheiro reservado Cofrinho          ← começo da descrição no fim da página
 *   Saldo final: R$ 10,00
 *   -- 1 of 3 --
 *   2/3
 *   Data Descrição ID da operação Valor Saldo
 *   14-10-2026 Mercado Livre 183057096477 R$ -150,00 R$ 2.450,00
 *
 *   - Cada lançamento começa com dd-mm-aaaa e termina na linha com
 *     "<ID da operação> R$ <valor> R$ <saldo>"; a descrição pode ocupar
 *     várias linhas e até começar na página anterior (linha solta antes da
 *     quebra de página, que vira prefixo da descrição seguinte).
 *   - Valor com sinal, saldo após o lançamento, ordem cronológica.
 *   - ID da operação é único: vira bankTransactionId "mercadopago:<id>".
 *   - "Rendimentos" é receita em Rendimentos (nunca transferência).
 *   - "Dinheiro reservado/retirado <cofrinho>" move dinheiro entre o saldo e
 *     um cofrinho que rende: Aplicação/Resgate, não receita nem despesa.
 */

import type { ParsedRow } from '@/lib/actions/import'
import { tryParseAmount, AMOUNT_NOT_RECOGNIZED } from '@/lib/import/csv'

export const MERCADOPAGO_ID_PREFIX = 'mercadopago:'
export const MERCADOPAGO_PROFILE_NAME = 'Mercado Pago'

const DATE_START_RE = /^(\d{2})-(\d{2})-(\d{4})\b\s*(.*)$/
/** Fim do lançamento: ID da operação, valor e saldo no fim da linha. */
const TAIL_RE = /(?:^|\s)(\d{6,})\s+R\$\s*(-?\s*[\d.]+,\d{2})\s+R\$\s*(-?\s*[\d.]+,\d{2})\s*$/

const PAGE_MARK_RE = /^--\s*\d+\s+of\s+\d+\s*--$/i
const PAGE_NUM_RE = /^\d+\/\d+$/
const TABLE_HEADER_RE = /^data\s+descri[cç][aã]o\s+id da opera[cç][aã]o\s+valor\s+saldo$/i
const META_RE = /^(extrato de conta|cpf\/cnpj:|de \d{2}-\d{2}-\d{4} al |saldo inicial:|saldo final:|saidas:|saídas:|entradas:|detalhe dos movimentos)/i
const FOOTER_START_RE = /^data de gera[cç][aã]o:/i
/** O rodapé termina na linha que acaba com o número da página ("... 3/3"). */
const FOOTER_END_RE = /\s\d+\/\d+\s*$/

export function detectMercadoPagoPdf(text: string): boolean {
  const t = text ?? ''
  return /DETALHE DOS MOVIMENTOS/i.test(t)
    && /ID da opera[cç][aã]o/i.test(t)
    && /EXTRATO DE CONTA/i.test(t)
}

export type MercadoPagoKind = 'yield' | 'reserve' | 'other'

export function classifyMercadoPago(description: string): MercadoPagoKind {
  const d = (description ?? '').trim()
  if (/^rendimentos?\b/i.test(d)) return 'yield'
  if (/^dinheiro (reservado|retirado)\b/i.test(d)) return 'reserve'
  return 'other'
}

function amountOf(s: string): number | null {
  return tryParseAmount(s.replace(/\s+/g, ''))
}

interface OpenRecord { date: string; parts: string[]; raw: string[] }

export function parseMercadoPagoPdf(text: string): ParsedRow[] {
  const rows: ParsedRow[] = []
  let open: OpenRecord | null = null
  /** Linhas soltas fora de um lançamento — prefixo do próximo (quebra de página). */
  let orphan: string[] = []
  let inFooter = false
  let seenTable = false

  const finish = (rec: OpenRecord, id: string, valueCell: string, balanceCell: string) => {
    const description = rec.parts.join(' ').replace(/\s+/g, ' ').trim()
    const raw = rec.raw.join(' ')
    const amount = amountOf(valueCell)
    const balance = amountOf(balanceCell)
    const bankTransactionId = `${MERCADOPAGO_ID_PREFIX}${id}`
    if (amount === null) {
      rows.push({ date: rec.date, description, amount: 0, type: 'expense', raw, balance, error: `${AMOUNT_NOT_RECOGNIZED}: "${valueCell}" (${description})` })
      return
    }
    const kind = classifyMercadoPago(description)
    rows.push({
      date: rec.date,
      description: description || 'Movimentação Mercado Pago',
      amount,
      type: amount >= 0 ? 'income' : 'expense',
      raw,
      balance,
      bankTransactionId,
      hashSalt: bankTransactionId,
      ...(kind === 'yield' && amount > 0 ? { categoryHint: 'Rendimentos', noTransfer: true } : {}),
      ...(kind === 'reserve' ? { investment: true, noTransfer: true } : {}),
    })
  }

  for (const rawLine of (text ?? '').split(/\r?\n/)) {
    const line = rawLine.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()
    if (!line) continue

    if (inFooter) {
      if (FOOTER_END_RE.test(line)) inFooter = false
      continue
    }
    if (FOOTER_START_RE.test(line)) { inFooter = !FOOTER_END_RE.test(line); continue }
    if (/^detalhe dos movimentos$/i.test(line)) { seenTable = true; orphan = []; continue }
    if (PAGE_MARK_RE.test(line) || PAGE_NUM_RE.test(line) || TABLE_HEADER_RE.test(line) || META_RE.test(line)) continue
    if (!seenTable) continue

    const start = line.match(DATE_START_RE)
    if (start) {
      // Lançamento anterior sem fim reconhecido: volta como erro, não some.
      if (open) {
        rows.push({ date: open.date, description: open.parts.join(' '), amount: 0, type: 'expense', raw: open.raw.join(' '), error: 'Linha incompleta no PDF (sem valor/saldo)' })
      }
      const [, d, m, y, rest] = start
      open = { date: `${y}-${m}-${d}`, parts: [...orphan], raw: [...orphan, line] }
      orphan = []
      const tail = rest.match(TAIL_RE)
      if (tail) {
        open.parts.push(rest.slice(0, tail.index).trim())
        finish(open, tail[1], tail[2], tail[3])
        open = null
      } else {
        open.parts.push(rest)
      }
      continue
    }

    if (open) {
      open.raw.push(line)
      const tail = line.match(TAIL_RE)
      if (tail) {
        open.parts.push(line.slice(0, tail.index).trim())
        finish(open, tail[1], tail[2], tail[3])
        open = null
      } else {
        open.parts.push(line)
      }
      continue
    }

    orphan.push(line)
  }

  if (open) {
    rows.push({ date: open.date, description: open.parts.join(' '), amount: 0, type: 'expense', raw: open.raw.join(' '), error: 'Linha incompleta no PDF (sem valor/saldo)' })
  }
  return rows
}

/** "Saldo inicial" e "Saldo final" do cabeçalho, para conferência. */
export function mercadoPagoSummary(text: string): { opening: number | null; closing: number | null } {
  const grab = (re: RegExp) => {
    const m = (text ?? '').match(re)
    return m ? amountOf(m[1]) : null
  }
  return {
    opening: grab(/Saldo inicial:\s*R\$\s*(-?\s*[\d.]+,\d{2})/i),
    closing: grab(/Saldo final:\s*R\$\s*(-?\s*[\d.]+,\d{2})/i),
  }
}
