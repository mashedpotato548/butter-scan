/// <reference lib="webworker" />
/*
 * Builds the PDF off the main thread: composites overlays (redactions,
 * signatures, watermark) into each page, encodes JPEG at the requested
 * quality, adds an invisible OCR text layer, and shrinks until a size target is met.
 */
import {
  PDFDocument,
  StandardFonts,
  beginText,
  endText,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  setCharacterSqueeze,
  showText,
  TextRenderingMode,
  type PDFFont,
  type PDFName,
  type PDFPage,
} from 'pdf-lib'
import type { Layout, OcrWord, Overlay } from '../types.ts'

declare const self: DedicatedWorkerGlobalScope

export interface ExportPage {
  image: Blob
  width: number
  height: number
  overlays: (Overlay & { sig?: Blob })[]
  words?: OcrWord[]
}

export interface ExportRequest {
  title: string
  pages: ExportPage[]
  layout: Layout
  maxSide: number
  quality: number
  targetBytes: number | null
  watermark: string | null
  pageSize: 'a4' | 'fit'
  textLayer: boolean
}

const A4: [number, number] = [595.28, 841.89]
const MM = 72 / 25.4

/** Progressive compression ladder used to reach a size target. */
const LADDER: [number, number][] = [
  [3200, 0.92],
  [2339, 0.8],
  [2000, 0.74],
  [1754, 0.68],
  [1500, 0.6],
  [1300, 0.52],
  [1100, 0.46],
  [950, 0.4],
  [800, 0.34],
]

const bitmaps = new Map<Blob, ImageBitmap>()
async function bmp(b: Blob) {
  let x = bitmaps.get(b)
  if (!x) { x = await createImageBitmap(b); bitmaps.set(b, x) }
  return x
}

function drawWatermark(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number, text: string) {
  const size = Math.max(14, Math.round(Math.min(w, h) * 0.038))
  ctx.save()
  ctx.translate(w / 2, h / 2)
  ctx.rotate(-Math.PI / 6)
  ctx.font = `600 ${size}px -apple-system, "Helvetica Neue", Arial, sans-serif`
  ctx.fillStyle = 'rgba(60, 70, 90, 0.22)'
  ctx.textBaseline = 'middle'
  const label = `${text}   ·   `
  const tw = ctx.measureText(label).width || size * 10
  const diag = Math.hypot(w, h)
  let row = 0
  for (let y = -diag / 2; y < diag / 2; y += size * 3.2, row++) {
    const off = (row % 2) * (tw / 2)
    for (let x = -diag / 2 - off; x < diag / 2; x += tw) ctx.fillText(label, x, y)
  }
  ctx.restore()
}

async function compose(p: ExportPage, maxSide: number, q: number, watermark: string | null): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const s = Math.min(1, maxSide / Math.max(p.width, p.height))
  const w = Math.round(p.width * s), h = Math.round(p.height * s)
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(await bmp(p.image), 0, 0, w, h)
  for (const o of p.overlays) {
    if (o.kind === 'redact') {
      ctx.fillStyle = '#000'
      ctx.fillRect(o.x * w, o.y * h, o.w * w, o.h * h)
    } else if (o.sig) {
      ctx.drawImage(await bmp(o.sig), o.x * w, o.y * h, o.w * w, o.h * h)
    }
  }
  if (watermark) drawWatermark(ctx, w, h, watermark)
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: q })
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h }
}

function addTextLayer(page: PDFPage, font: PDFFont, fontKey: PDFName, words: OcrWord[], x: number, y: number, w: number, h: number) {
  const charset = new Set(font.getCharacterSet())
  const ops = [beginText(), setTextRenderingMode(TextRenderingMode.Invisible)]
  for (const wd of words) {
    const t = [...wd.t].filter((ch) => charset.has(ch.codePointAt(0)!)).join('')
    if (!t) continue
    const bw = (wd.x1 - wd.x0) * w
    const bh = (wd.y1 - wd.y0) * h
    const size = Math.max(1, bh * 0.92)
    const natural = font.widthOfTextAtSize(t, size)
    const squeeze = natural > 0 ? Math.max(10, Math.min(400, (bw / natural) * 100)) : 100
    ops.push(
      setFontAndSize(fontKey, size),
      setCharacterSqueeze(squeeze),
      setTextMatrix(1, 0, 0, 1, x + wd.x0 * w, y + (1 - wd.y1) * h + bh * 0.18),
      showText(font.encodeText(t)),
    )
  }
  ops.push(endText())
  page.pushOperators(...ops)
}

function fit(iw: number, ih: number, bw: number, bh: number) {
  const s = Math.min(bw / iw, bh / ih)
  return { w: iw * s, h: ih * s }
}

async function build(req: ExportRequest, maxSide: number, q: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(req.title)
  pdf.setCreator('Butter Scan')
  pdf.setProducer('Butter Scan')
  const font = await pdf.embedFont(StandardFonts.Helvetica)

  const textOn = (page: PDFPage, p: ExportPage, x: number, y: number, w: number, h: number) => {
    if (!req.textLayer || !p.words?.length) return
    const key = page.node.newFontDictionary(font.name, font.ref)
    addTextLayer(page, font, key, p.words, x, y, w, h)
  }

  if (req.layout === 'idcard') {
    // Recto/verso at real ID-1 size (85.6 × 54 mm) on a single A4 page.
    for (let i = 0; i < req.pages.length; i += 2) {
      const page = pdf.addPage(A4)
      const pair = req.pages.slice(i, i + 2)
      const boxes = []
      for (const p of pair) {
        const img = await compose(p, Math.min(maxSide, 1400), Math.max(q, 0.6), req.watermark)
        const landscape = img.w >= img.h
        const long = 85.6 * MM
        const dims = landscape ? { w: long, h: (long * img.h) / img.w } : { w: (long * img.w) / img.h, h: long }
        boxes.push({ p, img, ...dims })
      }
      const gap = 18 * MM
      const total = boxes.reduce((s, b) => s + b.h, 0) + gap * (boxes.length - 1)
      let top = (A4[1] + total) / 2
      for (const b of boxes) {
        const x = (A4[0] - b.w) / 2
        const y = top - b.h
        const jpg = await pdf.embedJpg(b.img.bytes)
        page.drawImage(jpg, { x, y, width: b.w, height: b.h })
        textOn(page, b.p, x, y, b.w, b.h)
        top = y - gap
      }
    }
  } else {
    for (const p of req.pages) {
      const img = await compose(p, maxSide, q, req.watermark)
      const landscape = img.w > img.h
      let pw: number, ph: number
      if (req.pageSize === 'a4') [pw, ph] = landscape ? [A4[1], A4[0]] : A4
      else {
        pw = landscape ? A4[1] : A4[0]
        ph = (pw * img.h) / img.w
      }
      const page = pdf.addPage([pw, ph])
      const d = fit(img.w, img.h, pw, ph)
      const x = (pw - d.w) / 2, y = (ph - d.h) / 2
      const jpg = await pdf.embedJpg(img.bytes)
      page.drawImage(jpg, { x, y, width: d.w, height: d.h })
      textOn(page, p, x, y, d.w, d.h)
    }
  }
  return pdf.save({ useObjectStreams: true })
}

async function exportPdf(req: ExportRequest) {
  let start = LADDER.findIndex(([m]) => m <= req.maxSide)
  if (start < 0) start = LADDER.length - 1
  let bytes = await build(req, req.maxSide, req.quality)
  let reached = !req.targetBytes || bytes.byteLength <= req.targetBytes
  for (let i = start + 1; !reached && i < LADDER.length; i++) {
    bytes = await build(req, LADDER[i][0], LADDER[i][1])
    reached = bytes.byteLength <= req.targetBytes!
  }
  for (const b of bitmaps.values()) b.close()
  bitmaps.clear()
  return { bytes, reached }
}

self.onmessage = async (e: MessageEvent) => {
  const { id, payload } = e.data
  try {
    const { bytes, reached } = await exportPdf(payload)
    self.postMessage({ id, result: { bytes, reached } }, [bytes.buffer])
  } catch (err) {
    self.postMessage({ id, error: String((err as Error)?.message ?? err) })
  }
}
