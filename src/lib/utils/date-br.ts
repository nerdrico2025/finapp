/** Datas no formato brasileiro (DD/MM/AAAA) ↔ ISO (AAAA-MM-DD). */

export function isoToBr(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** "13/05/2027" → "2027-05-13"; '' se incompleta ou inexistente (31/02). */
export function brToIso(br: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br)
  if (!m) return ''
  const [, dd, mm, yyyy] = m
  const d = Number(dd), mo = Number(mm), y = Number(yyyy)
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return ''
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  if (d > last) return ''
  return `${yyyy}-${mm}-${dd}`
}

/** Aplica a máscara DD/MM/AAAA aos dígitos digitados. */
export function maskBr(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}
