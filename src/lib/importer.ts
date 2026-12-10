import { vision } from './vision/vision'
import { uid } from './db'
import { app, type Captured } from './state.svelte'

/** Turns photos from the gallery into scanned pages (with edge detection). */
export async function importImages(files: File[], onProgress?: (i: number, n: number) => void): Promise<Captured[]> {
  const out: Captured[] = []
  for (let i = 0; i < files.length; i++) {
    onProgress?.(i, files.length)
    const filter = app.settings.defaultFilter
    const r = await vision.ingest({ blob: files[i], key: uid(), mode: 'doc', hint: null, filter, detect: true })
    out.push({ ...r, filter })
  }
  return out
}

/** Rasterises an existing PDF so its pages can be edited, signed, merged… */
export async function importPdf(file: File, onProgress?: (i: number, n: number) => void): Promise<Captured[]> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const pdf = await task.promise
  const out: Captured[] = []
  for (let n = 1; n <= pdf.numPages; n++) {
    onProgress?.(n - 1, pdf.numPages)
    const page = await pdf.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(3, 2339 / Math.max(base.width, base.height))
    const vp = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(vp.width)
    canvas.height = Math.round(vp.height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.9))
    const r = await vision.ingest({ blob, key: uid(), mode: 'doc', hint: null, filter: 'original', detect: false })
    out.push({ ...r, filter: 'original' })
    canvas.width = canvas.height = 0
  }
  await task.destroy()
  return out
}
