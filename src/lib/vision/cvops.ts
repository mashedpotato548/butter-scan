/*
 * Pure OpenCV.js routines: document detection, perspective correction and
 * "scanner" filters. Shared by the vision worker and the Node tests.
 * Every Mat created here is deleted here unless it is returned.
 */
import type { FilterId, Pt } from '../types.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mat = any

export type PxQuad = [Pt, Pt, Pt, Pt]

export interface DetectOptions {
  /** minimum area as a fraction of the image */
  minArea: number
  /** accepted long/short side ratio range */
  aspect?: [number, number]
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** Orders 4 points clockwise starting at top-left (image coordinates, y down). */
export function orderQuad(pts: Pt[]): PxQuad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
  let start = 0
  for (let i = 1; i < 4; i++) if (sorted[i].x + sorted[i].y < sorted[start].x + sorted[start].y) start = i
  return [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]) as PxQuad
}

export function quadArea(q: Pt[]): number {
  let a = 0
  for (let i = 0; i < q.length; i++) {
    const p = q[i], n = q[(i + 1) % q.length]
    a += p.x * n.y - n.x * p.y
  }
  return Math.abs(a) / 2
}

function angleOk(q: PxQuad): boolean {
  for (let i = 0; i < 4; i++) {
    const p = q[(i + 3) % 4], c = q[i], n = q[(i + 1) % 4]
    const v1 = { x: p.x - c.x, y: p.y - c.y }, v2 = { x: n.x - c.x, y: n.y - c.y }
    const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1)
    const deg = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
    if (deg < 55 || deg > 125) return false
  }
  return true
}

function sideRatio(q: PxQuad): number {
  const w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2
  const h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2
  return Math.max(w, h) / Math.max(1, Math.min(w, h))
}

function median(cv: CV, gray: Mat): number {
  const hist = new Array(256).fill(0)
  const d = gray.data as Uint8Array
  const step = Math.max(1, Math.floor(d.length / 40000))
  let n = 0
  for (let i = 0; i < d.length; i += step) { hist[d[i]]++; n++ }
  let acc = 0
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n / 2) return v }
  void cv
  return 128
}

/** Finds the most plausible document quadrilateral in an RGBA image. */
export function detectQuad(cv: CV, src: Mat, opts: DetectOptions): { quad: PxQuad; score: number } | null {
  const W = src.cols, H = src.rows, A = W * H
  const gray = new cv.Mat()
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)
  const ks = Math.max(5, Math.round(Math.min(W, H) / 60) | 1)
  const kClose = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(ks, ks))
  cv.morphologyEx(gray, gray, cv.MORPH_CLOSE, kClose)
  cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0)
  kClose.delete()

  let best: { quad: PxQuad; score: number } | null = null
  const k3 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3))

  const consider = (bin: Mat) => {
    const contours = new cv.MatVector()
    const hier = new cv.Mat()
    cv.findContours(bin, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i)
      const area = cv.contourArea(c)
      if (area < opts.minArea * A) { c.delete(); continue }
      const hull = new cv.Mat()
      cv.convexHull(c, hull, false, true)
      const peri = cv.arcLength(hull, true)
      for (const eps of [0.015, 0.025, 0.035, 0.05]) {
        const approx = new cv.Mat()
        cv.approxPolyDP(hull, approx, eps * peri, true)
        if (approx.rows === 4) {
          const d = approx.data32S
          const q = orderQuad([0, 1, 2, 3].map((j) => ({ x: d[j * 2], y: d[j * 2 + 1] })))
          const qa = quadArea(q)
          // reject the frame of the image itself
          const hugsFrame = q.every((p) => p.x <= 2 || p.y <= 2 || p.x >= W - 3 || p.y >= H - 3) && qa > 0.97 * A
          const r = sideRatio(q)
          const aspectOk = !opts.aspect || (r >= opts.aspect[0] && r <= opts.aspect[1])
          if (!hugsFrame && qa >= opts.minArea * A && angleOk(q) && aspectOk) {
            // prefer large quads whose area matches the contour (rectangular blobs)
            const fill = Math.min(1, area / qa)
            const score = qa * (0.6 + 0.4 * fill)
            if (!best || score > best.score) best = { quad: q, score }
          }
          approx.delete()
          break
        }
        approx.delete()
      }
      hull.delete()
      c.delete()
    }
    contours.delete()
    hier.delete()
  }

  const edges = new cv.Mat()
  const med = median(cv, gray)
  const thresholds: [number, number][] = [
    [Math.max(10, 0.4 * med), Math.max(30, Math.min(250, 1.0 * med))],
    [30, 90],
    [70, 180],
  ]
  for (const [lo, hi] of thresholds) {
    cv.Canny(gray, edges, lo, hi)
    cv.dilate(edges, edges, k3)
    consider(edges)
  }
  // Brightness segmentation: paper is usually brighter than what it lies on.
  cv.threshold(gray, edges, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU)
  consider(edges)

  edges.delete()
  k3.delete()
  gray.delete()
  return best
}

const A4 = Math.SQRT2

/** Output size (w,h) of the corrected document for a quad. */
export function warpSize(q: PxQuad, forceAspect: number | undefined, maxSide: number): { w: number; h: number } {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2]))
  let h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]))
  const long = Math.max(w, h), short = Math.min(w, h)
  let ratio = long / Math.max(1, short)
  if (forceAspect) ratio = forceAspect
  else if (Math.abs(ratio - A4) / A4 < 0.06) ratio = A4
  if (w >= h) h = w / ratio
  else w = h / ratio
  const s = Math.min(1.25, maxSide / Math.max(w, h))
  return { w: Math.max(16, Math.round(w * s)), h: Math.max(16, Math.round(h * s)) }
}

export function warp(cv: CV, src: Mat, q: PxQuad | null, forceAspect: number | undefined, maxSide: number): Mat {
  const out = new cv.Mat()
  if (!q) {
    let { cols: w, rows: h } = src
    if (forceAspect) {
      // centre-crop to aspect
      const r = Math.max(w, h) / Math.min(w, h)
      let cw = w, ch = h
      if (r > forceAspect) { if (w > h) cw = Math.round(h * forceAspect); else ch = Math.round(w * forceAspect) }
      else { if (w > h) ch = Math.round(w / forceAspect); else cw = Math.round(h / forceAspect) }
      const roi = src.roi(new cv.Rect(Math.round((w - cw) / 2), Math.round((h - ch) / 2), cw, ch))
      const s = Math.min(1, maxSide / Math.max(cw, ch))
      cv.resize(roi, out, new cv.Size(Math.round(cw * s), Math.round(ch * s)), 0, 0, cv.INTER_AREA)
      roi.delete()
      return out
    }
    const s = Math.min(1, maxSide / Math.max(w, h))
    if (s < 1) cv.resize(src, out, new cv.Size(Math.round(w * s), Math.round(h * s)), 0, 0, cv.INTER_AREA)
    else src.copyTo(out)
    return out
  }
  const { w, h } = warpSize(q, forceAspect, maxSide)
  const sp = cv.matFromArray(4, 1, cv.CV_32FC2, q.flatMap((p) => [p.x, p.y]))
  // slight inset so the table never bleeds into the page border
  const m = Math.round(Math.min(w, h) * 0.006)
  const dp = cv.matFromArray(4, 1, cv.CV_32FC2, [-m, -m, w - 1 + m, -m, w - 1 + m, h - 1 + m, -m, h - 1 + m])
  const M = cv.getPerspectiveTransform(sp, dp)
  cv.warpPerspective(src, out, M, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_REPLICATE)
  sp.delete(); dp.delete(); M.delete()
  return out
}

/** Divides a single channel by its estimated background: removes shadows, whitens paper. */
function flatten(cv: CV, ch: Mat): Mat {
  const small = new cv.Mat()
  const f = 0.25
  cv.resize(ch, small, new cv.Size(0, 0), f, f, cv.INTER_AREA)
  const k = Math.max(5, Math.round(Math.min(small.cols, small.rows) / 70) | 1)
  const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k))
  cv.dilate(small, small, kernel)
  cv.medianBlur(small, small, Math.min(31, (k * 3) | 1))
  const bg = new cv.Mat()
  cv.resize(small, bg, new cv.Size(ch.cols, ch.rows), 0, 0, cv.INTER_LINEAR)
  const out = new cv.Mat()
  cv.divide(ch, bg, out, 255)
  small.delete(); bg.delete(); kernel.delete()
  return out
}

function flattenRGB(cv: CV, rgba: Mat): Mat {
  const rgb = new cv.Mat()
  cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB)
  const chans = new cv.MatVector()
  cv.split(rgb, chans)
  const outV = new cv.MatVector()
  for (let i = 0; i < 3; i++) {
    const c = chans.get(i)
    const f = flatten(cv, c)
    outV.push_back(f)
    c.delete(); f.delete()
  }
  cv.merge(outV, rgb)
  chans.delete(); outV.delete()
  return rgb
}

/** Contrast curve pivoting on white: ink gets deeper, paper stays white. */
function deepen(cv: CV, m: Mat, k: number) {
  m.convertTo(m, -1, k, -(k - 1) * 255)
}

function toRGBA(cv: CV, m: Mat, code: number): Mat {
  const out = new cv.Mat()
  cv.cvtColor(m, out, code)
  return out
}

export function applyFilter(cv: CV, rgba: Mat, filter: FilterId): Mat {
  switch (filter) {
    case 'original': {
      const out = new cv.Mat()
      rgba.copyTo(out)
      return out
    }
    case 'auto': {
      const rgb = flattenRGB(cv, rgba)
      deepen(cv, rgb, 1.22)
      // gentle saturation boost so stamps and highlights stay alive
      const hsv = new cv.Mat()
      cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV)
      const ch = new cv.MatVector()
      cv.split(hsv, ch)
      const s = ch.get(1)
      s.convertTo(s, -1, 1.25, 0)
      ch.set(1, s)
      cv.merge(ch, hsv)
      cv.cvtColor(hsv, rgb, cv.COLOR_HSV2RGB)
      s.delete(); ch.delete(); hsv.delete()
      const out = toRGBA(cv, rgb, cv.COLOR_RGB2RGBA)
      rgb.delete()
      return out
    }
    case 'gray': {
      const g = new cv.Mat()
      cv.cvtColor(rgba, g, cv.COLOR_RGBA2GRAY)
      const f = flatten(cv, g)
      deepen(cv, f, 1.3)
      const out = toRGBA(cv, f, cv.COLOR_GRAY2RGBA)
      g.delete(); f.delete()
      return out
    }
    case 'bw': {
      const g = new cv.Mat()
      cv.cvtColor(rgba, g, cv.COLOR_RGBA2GRAY)
      const f = flatten(cv, g)
      const bin = new cv.Mat()
      const bs = Math.max(15, Math.round(Math.min(f.cols, f.rows) / 30) | 1)
      cv.adaptiveThreshold(f, bin, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, bs, 14)
      // keep anything clearly dark even inside large dark areas
      const dark = new cv.Mat()
      cv.threshold(f, dark, 110, 255, cv.THRESH_BINARY)
      cv.bitwise_and(bin, dark, bin)
      cv.medianBlur(bin, bin, 3)
      const out = toRGBA(cv, bin, cv.COLOR_GRAY2RGBA)
      g.delete(); f.delete(); bin.delete(); dark.delete()
      return out
    }
    case 'color': {
      const rgb = new cv.Mat()
      cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB)
      const lab = new cv.Mat()
      cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab)
      const ch = new cv.MatVector()
      cv.split(lab, ch)
      const L = ch.get(0)
      const clahe = new cv.CLAHE(1.8, new cv.Size(8, 8))
      clahe.apply(L, L)
      ch.set(0, L)
      cv.merge(ch, lab)
      cv.cvtColor(lab, rgb, cv.COLOR_Lab2RGB)
      // unsharp mask
      const blur = new cv.Mat()
      cv.GaussianBlur(rgb, blur, new cv.Size(0, 0), 1.6)
      cv.addWeighted(rgb, 1.45, blur, -0.45, 0, rgb)
      // saturation
      const hsv = new cv.Mat()
      cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV)
      const hc = new cv.MatVector()
      cv.split(hsv, hc)
      const s = hc.get(1)
      s.convertTo(s, -1, 1.12, 0)
      hc.set(1, s)
      cv.merge(hc, hsv)
      cv.cvtColor(hsv, rgb, cv.COLOR_HSV2RGB)
      const out = toRGBA(cv, rgb, cv.COLOR_RGB2RGBA)
      L.delete(); ch.delete(); lab.delete(); clahe.delete(); blur.delete(); s.delete(); hc.delete(); hsv.delete(); rgb.delete()
      return out
    }
  }
}

export function rotate(cv: CV, m: Mat, rotation: number): Mat {
  const out = new cv.Mat()
  if (rotation === 90) cv.rotate(m, out, cv.ROTATE_90_CLOCKWISE)
  else if (rotation === 180) cv.rotate(m, out, cv.ROTATE_180)
  else if (rotation === 270) cv.rotate(m, out, cv.ROTATE_90_COUNTERCLOCKWISE)
  else m.copyTo(out)
  return out
}
