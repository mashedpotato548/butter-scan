import PdfWorker from './pdf.worker.ts?worker'
import type { ExportRequest } from './pdf.worker'
import { getBlob, pages as pagesDb } from '../db'
import { app } from '../state.svelte'
import { QUALITIES, type Doc, type QualityId } from '../types'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: { bytes: Uint8Array; reached: boolean }) => void; reject: (e: Error) => void }>()

function w() {
  if (!worker) {
    worker = new PdfWorker()
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id)
      if (!p) return
      pending.delete(e.data.id)
      if (e.data.error) p.reject(new Error(e.data.error))
      else p.resolve(e.data.result)
    }
  }
  return worker
}

export interface ExportOptions {
  quality: QualityId
  targetBytes: number | null
  watermark: string | null
  textLayer: boolean
  pageSize: 'a4' | 'fit'
  layout: Doc['layout']
}

export async function buildPdf(doc: Doc, o: ExportOptions): Promise<{ file: File; reached: boolean }> {
  const ps = await pagesDb.ofDoc(doc)
  const sigBlobs = new Map<string, Blob>()
  for (const s of app.signatures) {
    const b = await getBlob(s.key)
    if (b) sigBlobs.set(s.id, b)
  }
  const pages: ExportRequest['pages'] = []
  for (const p of ps) {
    const image = await getBlob(p.processedKey)
    if (!image) continue
    pages.push({
      image,
      width: p.width,
      height: p.height,
      overlays: p.overlays.map((ov) => ({ ...ov, sig: ov.signatureId ? sigBlobs.get(ov.signatureId) : undefined })),
      words: p.ocr?.words,
    })
  }
  const q = QUALITIES[o.quality]
  const req: ExportRequest = {
    title: doc.name,
    pages,
    layout: o.layout,
    maxSide: q.maxSide,
    quality: q.q,
    targetBytes: o.targetBytes,
    watermark: o.watermark,
    pageSize: o.pageSize,
    textLayer: o.textLayer,
  }
  const id = ++seq
  const res = await new Promise<{ bytes: Uint8Array; reached: boolean }>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    w().postMessage({ id, payload: req })
  })
  const name = `${doc.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Document'}.pdf`
  return { file: new File([res.bytes as BlobPart], name, { type: 'application/pdf' }), reached: res.reached }
}
