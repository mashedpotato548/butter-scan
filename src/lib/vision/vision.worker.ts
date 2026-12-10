/// <reference lib="webworker" />
/*
 * Vision worker: owns OpenCV. Live detection, ingestion of captures,
 * re-processing (crop / filter / rotation) and filter previews.
 */
import { applyFilter, detectQuad, rotate, warp, type PxQuad } from './cvops.ts'
import type { FilterId, Quad } from '../types.ts'

declare const self: DedicatedWorkerGlobalScope
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cv: any = null
let cvReady: Promise<void> | null = null

function loadCv(): Promise<void> {
  if (cvReady) return cvReady
  cvReady = (async () => {
    const res = await fetch('/vendor/opencv.js')
    const code = await res.text()
    // indirect eval: runs in global scope, the UMD wrapper sets globalThis.cv
    ;(0, eval)(code)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let m: any = (globalThis as any).cv
    if (m instanceof Promise) m = await m
    else if (!m.Mat) await new Promise<void>((r) => (m.onRuntimeInitialized = () => r()))
    cv = m
  })()
  return cvReady
}

const DETECT_DOC = { minArea: 0.1 }
const DETECT_ID = { minArea: 0.03, aspect: [1.2, 2.1] as [number, number] }

// ---- helpers ---------------------------------------------------------------

async function decode(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob)
}

function bitmapToMat(bmp: ImageBitmap, maxSide = Infinity) {
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s)
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0, w, h)
  const id = ctx.getImageData(0, 0, w, h)
  return cv.matFromImageData(id)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function matToBlob(m: any, quality: number, maxSide = Infinity): Promise<Blob> {
  let src = m
  if (Math.max(m.cols, m.rows) > maxSide) {
    const s = maxSide / Math.max(m.cols, m.rows)
    src = new cv.Mat()
    cv.resize(m, src, new cv.Size(Math.round(m.cols * s), Math.round(m.rows * s)), 0, 0, cv.INTER_AREA)
  }
  const c = new OffscreenCanvas(src.cols, src.rows)
  const ctx = c.getContext('2d')!
  ctx.putImageData(new ImageData(new Uint8ClampedArray(src.data), src.cols, src.rows), 0, 0)
  if (src !== m) src.delete()
  return c.convertToBlob({ type: 'image/jpeg', quality })
}

const toPx = (q: Quad, w: number, h: number): PxQuad => q.map((p) => ({ x: p.x * w, y: p.y * h })) as PxQuad
const toNorm = (q: PxQuad, w: number, h: number): Quad => q.map((p) => ({ x: p.x / w, y: p.y / h })) as Quad

/** Cache of the last decoded source to make crop / filter changes instant. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let srcCache: { key: string; mat: any } | null = null
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let warpCache: { key: string; mat: any } | null = null

async function sourceMat(key: string, blob: Blob) {
  if (srcCache?.key === key) return srcCache.mat
  srcCache?.mat.delete()
  warpCache?.mat.delete()
  warpCache = null
  const bmp = await decode(blob)
  const mat = bitmapToMat(bmp)
  bmp.close()
  srcCache = { key, mat }
  return mat
}

// ---- operations ------------------------------------------------------------

interface ProcessArgs {
  key: string
  original: Blob
  quad: Quad | null
  filter: FilterId
  rotation: number
  forceAspect?: number
  maxSide: number
}

async function processPage(a: ProcessArgs) {
  await loadCv()
  const src = await sourceMat(a.key, a.original)
  const wkey = `${a.key}|${JSON.stringify(a.quad)}|${a.forceAspect}|${a.maxSide}`
  let warped
  if (warpCache?.key === wkey) warped = warpCache.mat
  else {
    warpCache?.mat.delete()
    warped = warp(cv, src, a.quad ? toPx(a.quad, src.cols, src.rows) : null, a.forceAspect, a.maxSide)
    warpCache = { key: wkey, mat: warped }
  }
  const filtered = applyFilter(cv, warped, a.filter)
  const rotated = rotate(cv, filtered, a.rotation)
  filtered.delete()
  const processed = await matToBlob(rotated, 0.9)
  const thumb = await matToBlob(rotated, 0.78, 420)
  const res = { processed, thumb, width: rotated.cols, height: rotated.rows }
  rotated.delete()
  return res
}

async function previews(a: Omit<ProcessArgs, 'filter' | 'maxSide'> & { filters: FilterId[]; size: number }) {
  await loadCv()
  const src = await sourceMat(a.key, a.original)
  const small = warp(cv, src, a.quad ? toPx(a.quad, src.cols, src.rows) : null, a.forceAspect, a.size * 2)
  const out: { filter: FilterId; blob: Blob }[] = []
  for (const f of a.filters) {
    const m = applyFilter(cv, small, f)
    const r = rotate(cv, m, a.rotation)
    out.push({ filter: f, blob: await matToBlob(r, 0.8, a.size) })
    m.delete(); r.delete()
  }
  small.delete()
  return out
}

function detectOn(mat: unknown, mode: 'doc' | 'id'): PxQuad | null {
  const r = detectQuad(cv, mat, mode === 'id' ? DETECT_ID : DETECT_DOC)
  return r?.quad ?? null
}

async function detectLive(image: ImageData, mode: 'doc' | 'id'): Promise<Quad | null> {
  await loadCv()
  const m = cv.matFromImageData(image)
  const q = detectOn(m, mode)
  m.delete()
  return q ? toNorm(q, image.width, image.height) : null
}

interface IngestArgs {
  bitmap?: ImageBitmap
  blob?: Blob
  key: string
  mode: 'doc' | 'id'
  hint: Quad | null
  /** for ID mode: normalized guide rect used when nothing is detected */
  guide?: { x: number; y: number; w: number; h: number } | null
  filter: FilterId
  detect: boolean
  forceAspect?: number
}

async function ingest(a: IngestArgs) {
  await loadCv()
  const bmp = a.bitmap ?? (await decode(a.blob!))
  const full = bitmapToMat(bmp, 4000)
  bmp.close()
  const original = await matToBlob(full, 0.9)
  let quad: Quad | null = null
  if (a.detect) {
    const small = new cv.Mat()
    const s = 900 / Math.max(full.cols, full.rows)
    cv.resize(full, small, new cv.Size(Math.round(full.cols * s), Math.round(full.rows * s)), 0, 0, cv.INTER_AREA)
    const q = detectOn(small, a.mode)
    if (q) quad = toNorm(q, small.cols, small.rows)
    small.delete()
  }
  if (!quad && a.hint) quad = a.hint
  if (!quad && a.guide) {
    const g = a.guide
    quad = [
      { x: g.x, y: g.y },
      { x: g.x + g.w, y: g.y },
      { x: g.x + g.w, y: g.y + g.h },
      { x: g.x, y: g.y + g.h },
    ]
  }
  srcCache?.mat.delete()
  warpCache?.mat.delete()
  warpCache = null
  srcCache = { key: a.key, mat: full }
  const p = await processPage({
    key: a.key,
    original,
    quad,
    filter: a.filter,
    rotation: 0,
    forceAspect: a.forceAspect,
    maxSide: a.mode === 'id' ? 2000 : 3200,
  })
  return { ...p, original, quad }
}

async function detectStill(blob: Blob, mode: 'doc' | 'id') {
  await loadCv()
  const bmp = await decode(blob)
  const m = bitmapToMat(bmp, 900)
  bmp.close()
  const q = detectOn(m, mode)
  const r = q ? toNorm(q, m.cols, m.rows) : null
  m.delete()
  return r
}

// ---- RPC -----------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const handlers: Record<string, (p: any) => Promise<unknown>> = {
  init: () => loadCv(),
  detect: (p) => detectLive(p.image, p.mode),
  ingest,
  process: processPage,
  previews,
  detectStill: (p) => detectStill(p.blob, p.mode),
}

self.onmessage = async (e: MessageEvent) => {
  const { id, type, payload } = e.data
  try {
    const result = await handlers[type](payload)
    self.postMessage({ id, result })
  } catch (err) {
    let message = String(err)
    if (typeof err === 'number' && cv?.exceptionFromPtr) {
      try { message = cv.exceptionFromPtr(err).msg } catch { /* ignore */ }
    }
    self.postMessage({ id, error: message })
  }
}
