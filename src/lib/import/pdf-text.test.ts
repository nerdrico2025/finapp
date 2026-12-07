import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extractPdfText } from './pdf-text'

describe('extractPdfText', () => {
  it('lê o texto com o pdf-parse instalado (API v2, classe PDFParse)', async () => {
    const buf = readFileSync(fileURLToPath(new URL('./__fixtures__/texto-simples.pdf', import.meta.url)))
    const text = await extractPdfText(buf)
    expect(text).toContain('EXTRATO TESTE 01-10-2026 R$ 12,34')
  })
})
