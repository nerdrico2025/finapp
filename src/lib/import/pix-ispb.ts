/**
 * Sugestão da outra conta num Pix RECEBIDO a partir do identificador do Pix.
 *
 * O end-to-end ID do Pix começa com "E" + o ISPB (8 dígitos) da instituição
 * de quem PAGOU. Num Pix recebido de uma conta sua, isso diz de qual banco o
 * dinheiro veio. Num Pix enviado, o ISPB é o do próprio banco do extrato, então
 * não ajuda (por isso só vale para entradas).
 *
 * A conta só é sugerida quando exatamente uma conta (fora a da importação)
 * tem no nome uma das palavras do banco, ou, entre várias, uma tem o nome
 * exatamente igual ao do banco.
 */

import { normalizeText } from '@/lib/duplicate-detection'

const BANKS_BY_ISPB: Record<string, string[]> = {
  '30306294': ['btg'],
  '10573521': ['mercado pago', 'mercadopago', 'mp'],
  '18236120': ['nubank', 'nu'],
  '90400888': ['santander'],
  '60701190': ['itau'],
  '60746948': ['bradesco'],
  '00000000': ['banco do brasil', 'bb'],
  '00360305': ['caixa'],
  '00416968': ['inter'],
  '01181521': ['sicredi'],
  '02038232': ['sicoob'],
  '62232889': ['necton'],
  '13140088': ['picpay'],
  '08561701': ['pagbank', 'pagseguro'],
  '31872495': ['c6'],
}

/** ISPB do pagador no end-to-end ID ("E30306294…", também com prefixo "sicredi:"). */
export function payerIspbOf(bankTransactionId: string | null | undefined): string | null {
  if (!bankTransactionId) return null
  const id = bankTransactionId.includes(':') ? bankTransactionId.slice(bankTransactionId.indexOf(':') + 1) : bankTransactionId
  const m = id.match(/^E(\d{8})\d{8,}/)
  return m ? m[1] : null
}

export function suggestAccountFromPixId(
  bankTransactionId: string | null | undefined,
  accounts: { id: string; name: string }[],
  importAccountId: string,
): string | null {
  const ispb = payerIspbOf(bankTransactionId)
  const words = ispb ? BANKS_BY_ISPB[ispb] : undefined
  if (!words) return null
  const matches = accounts.filter(a => {
    if (a.id === importAccountId) return false
    const name = ` ${normalizeText(a.name)} `
    return words.some(w => name.includes(` ${w} `))
  })
  if (matches.length === 1) return matches[0].id
  // Desempate: a conta cujo nome é exatamente o do banco ("BTG" × "Cartão BTG",
  // "Mercado Pago" × "MP - Emergência").
  const exact = matches.filter(a => words.includes(normalizeText(a.name)))
  return exact.length === 1 ? exact[0].id : null
}
