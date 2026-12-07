/**
 * Texto de um PDF com o pdf-parse, nas duas APIs:
 *   - v2 (instalada): classe PDFParse — new PDFParse({ data }).getText()
 *   - v1: função default pdfParse(buffer) → { text }
 * A importação de PDF chamava só a API v1; com a v2 o módulo não é função e
 * todo PDF caía em "PDF ilegível".
 */

type PdfParseV1 = (buf: Buffer) => Promise<{ text: string }>
interface PdfParseV2Instance { getText(): Promise<{ text: string }>; destroy?(): Promise<void> }
type PdfParseV2Class = new (opts: { data: Uint8Array }) => PdfParseV2Instance

export async function extractPdfText(buffer: Buffer): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = await import('pdf-parse')
  const V2: PdfParseV2Class | undefined = mod.PDFParse ?? mod.default?.PDFParse
  if (typeof V2 === 'function') {
    const parser = new V2({ data: new Uint8Array(buffer) })
    try {
      return (await parser.getText()).text ?? ''
    } finally {
      await parser.destroy?.().catch(() => {})
    }
  }
  const v1: PdfParseV1 | undefined =
    typeof mod.default === 'function' ? mod.default : typeof mod === 'function' ? mod : undefined
  if (!v1) throw new Error('pdf-parse sem API conhecida')
  return (await v1(buffer)).text ?? ''
}
