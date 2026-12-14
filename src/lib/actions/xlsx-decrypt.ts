'use server'

/**
 * Abre planilhas protegidas por senha (ex.: fatura do cartão BTG, que vem
 * com a senha do CPF). O SheetJS gratuito não decifra arquivos do Office, e a
 * biblioteca que decifra precisa do crypto do Node — por isso a decifragem é
 * feita aqui, no servidor.
 *
 * A senha chega junto com o arquivo, é usada uma vez e descartada: não é
 * gravada, não vai para o log e não volta para o navegador. Só o arquivo
 * decifrado volta, para ser lido como qualquer outro .xlsx.
 */

import officeCrypto from 'officecrypto-tool'

export type DecryptXlsxResult =
  | { ok: true; base64: string }
  | { ok: false; error: string }

export async function decryptXlsxAction(formData: FormData): Promise<DecryptXlsxResult> {
  const file = formData.get('file') as File | null
  const password = String(formData.get('password') ?? '')
  if (!file) return { ok: false, error: 'Arquivo não enviado.' }
  if (!password) return { ok: false, error: 'Informe a senha da planilha.' }

  const buffer = Buffer.from(await file.arrayBuffer())
  if (!officeCrypto.isEncrypted(buffer)) return { ok: true, base64: buffer.toString('base64') }
  try {
    const out = await officeCrypto.decrypt(buffer, { password })
    return { ok: true, base64: Buffer.from(out).toString('base64') }
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (/password/i.test(msg)) return { ok: false, error: 'Senha incorreta.' }
    console.error('[decryptXlsxAction] falha ao abrir planilha protegida:', msg)
    return { ok: false, error: 'Não foi possível abrir a planilha protegida.' }
  }
}
