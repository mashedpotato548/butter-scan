import { createWorker, type Worker } from 'tesseract.js'
import type { OcrResult, OcrWord } from './types'

let worker: Promise<Worker> | null = null

function getWorker() {
  worker ??= createWorker('fra', 1, {
    workerPath: '/tesseract/worker.min.js',
    corePath: '/tesseract/',
    langPath: '/tesseract/lang',
    workerBlobURL: false,
    gzip: true,
  })
  return worker
}

/** Downscale very large pages: Tesseract is fastest around 2000–2500 px. */
async function prepare(blob: Blob): Promise<{ image: Blob; w: number; h: number }> {
  const bmp = await createImageBitmap(blob)
  const s = Math.min(1, 2400 / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s)
  if (s === 1) { bmp.close(); return { image: blob, w, h } }
  const c = new OffscreenCanvas(w, h)
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  return { image: await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 }), w, h }
}

export async function recognize(blob: Blob): Promise<OcrResult> {
  const { image, w, h } = await prepare(blob)
  const wk = await getWorker()
  const { data } = await wk.recognize(image, {}, { text: true, blocks: true })
  const words: OcrWord[] = []
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines)
        for (const wd of l.words) {
          const t = wd.text.trim()
          if (!t || wd.confidence < 35) continue
          words.push({ t, x0: wd.bbox.x0 / w, y0: wd.bbox.y0 / h, x1: wd.bbox.x1 / w, y1: wd.bbox.y1 / h })
        }
  const text = (data.text ?? '').replace(/\n{3,}/g, '\n\n').trim()
  return { text, words }
}
