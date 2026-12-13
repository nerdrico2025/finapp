import type { ParsedRow } from '@/lib/actions/import'

/**
 * O hash de importação é feito de valor absoluto + data + descrição (+ sal do
 * perfil). Dois lançamentos legítimos com esses mesmos dados no mesmo arquivo
 * (Pix enviado e cancelado de R$ 129,99 no mesmo dia; envio e devolução de
 * R$ 136) teriam o mesmo hash, e o segundo seria descartado em silêncio na
 * gravação.
 *
 * A partir da 2ª ocorrência no arquivo, acrescenta "#n" ao sal. A 1ª ocorrência
 * fica com o hash de sempre (reimportar arquivos antigos continua reconhecendo
 * o que já foi gravado) e a numeração depende só da ordem no arquivo, então
 * reimportar o mesmo arquivo gera os mesmos hashes.
 */
export function withOccurrenceSalts<T extends Pick<ParsedRow, 'date' | 'amount' | 'description' | 'error' | 'hashSalt'>>(rows: T[]): T[] {
  const seen = new Map<string, number>()
  return rows.map(r => {
    if (r.error || !r.date) return r
    const key = [Math.abs(r.amount), r.date, (r.description ?? '').toLowerCase().trim(), r.hashSalt ?? ''].join('|')
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    return n === 1 ? r : { ...r, hashSalt: `${r.hashSalt ?? ''}#${n}` }
  })
}
