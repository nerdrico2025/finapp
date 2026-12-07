/**
 * Texto de um PDF com o pdf-parse 2.x (classe PDFParse), com a função da 1.x
 * como alternativa.
 *
 * Na Vercel só vão para a função os arquivos que o Next rastreia. O pdfjs
 * carrega o worker (pdf.worker.mjs) por um import dinâmico que o rastreio não
 * vê, e a leitura falhava com "Setting up fake worker failed" — todo PDF
 * virava "PDF ilegível". O pacote 'pdf-parse/worker' traz o worker embutido
 * como data URL (getData) e uma CanvasFactory para o Node; usando os dois,
 * nada é procurado em disco. Ver docs/troubleshooting.md do pdf-parse.
 */

type PdfParseV1 = (buf: Buffer) => Promise<{ text: string }>
interface PdfParseV2Instance { getText(): Promise<{ text: string }>; destroy?(): Promise<void> }
interface PdfParseV2Class {
  new (opts: { data: Uint8Array; CanvasFactory?: unknown }): PdfParseV2Instance
  setWorker?(src: string): unknown
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  // O worker precisa ser carregado antes do pdf-parse.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let worker: any = null
  try { worker = await import('pdf-parse/worker') } catch { /* 1.x não tem */ }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = await import('pdf-parse')
  const V2: PdfParseV2Class | undefined = mod.PDFParse ?? mod.default?.PDFParse
  if (typeof V2 === 'function') {
    const getData = worker?.getData ?? worker?.default?.getData
    const CanvasFactory = worker?.CanvasFactory ?? worker?.default?.CanvasFactory
    if (typeof getData === 'function') V2.setWorker?.(getData())
    const parser = new V2({ data: new Uint8Array(buffer), ...(CanvasFactory ? { CanvasFactory } : {}) })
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
