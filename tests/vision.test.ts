// Run: node tests/vision.test.ts  (Node >= 22.18, type stripping)
// Synthesizes photos of documents and checks detection + filters.
import { createRequire } from 'node:module'
import { writeFileSync, mkdirSync } from 'node:fs'
import { detectQuad, warp, applyFilter, rotate, orderQuad } from '../src/lib/vision/cvops.ts'
import type { FilterId } from '../src/lib/types.ts'

const require = createRequire(import.meta.url)
let cv = require('@techstark/opencv-js')
if (cv instanceof Promise) cv = await cv
else if (!cv.Mat) await new Promise((r) => (cv.onRuntimeInitialized = r))

const outDir = process.env.OUT_DIR
if (outDir) mkdirSync(outDir, { recursive: true })

function writePPM(name: string, m: any) {
  if (!outDir) return
  const rgb = new cv.Mat()
  cv.cvtColor(m, rgb, m.channels() === 4 ? cv.COLOR_RGBA2RGB : cv.COLOR_GRAY2RGB)
  const header = Buffer.from(`P6\n${rgb.cols} ${rgb.rows}\n255\n`)
  writeFileSync(`${outDir}/${name}.ppm`, Buffer.concat([header, Buffer.from(rgb.data)]))
  rgb.delete()
}

function scene(W: number, H: number, corners: number[][], opts: { bg: number[]; paper: number[]; shadow?: boolean; card?: boolean }) {
  const img = new cv.Mat(H, W, cv.CV_8UC4, new cv.Scalar(...opts.bg, 255))
  // table texture
  const d = img.data as Uint8Array
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 30
    d[i] = Math.max(0, Math.min(255, d[i] + n)); d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n)); d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n))
  }
  const pts = cv.matFromArray(4, 1, cv.CV_32SC2, corners.flat())
  const vec = new cv.MatVector(); vec.push_back(pts)
  cv.fillPoly(img, vec, new cv.Scalar(...opts.paper, 255))
  // fake text lines inside the paper using a perspective map
  const [tl, tr, br, bl] = corners
  const lerp = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  for (let i = 1; i < 14; i++) {
    const t = 0.08 + i * 0.06
    const l = lerp(tl, bl, t), r = lerp(tr, br, t)
    const a = lerp(l, r, 0.1), b = lerp(l, r, i % 3 === 0 ? 0.55 : 0.9)
    cv.line(img, new cv.Point(a[0], a[1]), new cv.Point(b[0], b[1]), new cv.Scalar(35, 35, 40, 255), opts.card ? 3 : 4)
  }
  if (opts.card) {
    const p = lerp(lerp(tl, bl, 0.25), lerp(tr, br, 0.25), 0.08)
    cv.rectangle(img, new cv.Point(p[0], p[1]), new cv.Point(p[0] + 90, p[1] + 120), new cv.Scalar(120, 90, 80, 255), -1)
  }
  if (opts.shadow) {
    // diagonal soft shadow
    const sh = new cv.Mat(H, W, cv.CV_8UC4, new cv.Scalar(0, 0, 0, 0))
    const sp = cv.matFromArray(4, 1, cv.CV_32SC2, [0, 0, W * 0.6, 0, W * 0.2, H, 0, H])
    const sv = new cv.MatVector(); sv.push_back(sp)
    cv.fillPoly(sh, sv, new cv.Scalar(70, 70, 70, 0))
    cv.GaussianBlur(sh, sh, new cv.Size(0, 0), 60)
    cv.subtract(img, sh, img)
    sh.delete(); sp.delete(); sv.delete()
  }
  cv.GaussianBlur(img, img, new cv.Size(3, 3), 0)
  pts.delete(); vec.delete()
  return img
}

function check(name: string, W: number, H: number, corners: number[][], o: any, detectOpts: any, tol = 0.03) {
  const img = scene(W, H, corners, o)
  const small = new cv.Mat()
  const s = 480 / Math.max(W, H)
  cv.resize(img, small, new cv.Size(Math.round(W * s), Math.round(H * s)), 0, 0, cv.INTER_AREA)
  const t0 = performance.now()
  const r = detectQuad(cv, small, detectOpts)
  const dt = performance.now() - t0
  if (!r) { console.log(`✗ ${name}: no quad (${dt.toFixed(0)}ms)`); small.delete(); img.delete(); return false }
  const expected = orderQuad(corners.map(([x, y]) => ({ x: x / W, y: y / H })))
  const got = r.quad.map((p) => ({ x: p.x / small.cols, y: p.y / small.rows }))
  const err = Math.max(...got.map((p, i) => Math.hypot(p.x - expected[i].x, p.y - expected[i].y)))
  const ok = err < tol
  console.log(`${ok ? '✓' : '✗'} ${name}: max corner error ${(err * 100).toFixed(2)}% (${dt.toFixed(0)}ms)`)
  if (ok) {
    const full = got.map((p) => ({ x: p.x * W, y: p.y * H })) as any
    const t1 = performance.now()
    const w = warp(cv, img, full, o.card ? 85.6 / 53.98 : undefined, 3200)
    const filters: FilterId[] = ['auto', 'color', 'gray', 'bw', 'original']
    for (const f of filters) {
      const m = applyFilter(cv, w, f)
      const rr = rotate(cv, m, 90)
      if (rr.rows !== m.cols) throw new Error('rotate')
      writePPM(`${name}-${f}`, m)
      m.delete(); rr.delete()
    }
    console.log(`   warp ${w.cols}x${w.rows} + 5 filters: ${(performance.now() - t1).toFixed(0)}ms`)
    writePPM(`${name}-scene`, img)
    w.delete()
  }
  small.delete(); img.delete()
  return ok
}

const docOpts = { minArea: 0.12 }
const results = [
  check('a4-straight', 2160, 3840, [[300, 500], [1860, 520], [1880, 2700], [280, 2690]], { bg: [90, 70, 55], paper: [235, 232, 225] }, docOpts),
  check('a4-tilted', 2160, 3840, [[500, 400], [1900, 800], [1500, 3100], [150, 2700]], { bg: [60, 60, 65], paper: [240, 238, 230] }, docOpts),
  check('a4-perspective-shadow', 2160, 3840, [[600, 700], [1600, 720], [2000, 3300], [180, 3250]], { bg: [140, 120, 100], paper: [245, 243, 238], shadow: true }, docOpts),
  check('a4-light-table', 2160, 3840, [[350, 600], [1800, 560], [1850, 2650], [320, 2700]], { bg: [200, 196, 188], paper: [250, 250, 248] }, docOpts),
  check('id-card', 2160, 3840, [[500, 1500], [1650, 1450], [1690, 2180], [520, 2240]], { bg: [40, 40, 45], paper: [200, 215, 225], card: true }, { minArea: 0.04, aspect: [1.2, 2.0] }),
]
const pass = results.filter(Boolean).length
console.log(`\n${pass}/${results.length} passed`)
process.exit(pass === results.length ? 0 : 1)
