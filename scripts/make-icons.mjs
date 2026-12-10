// Renders the app icons and iPhone launch screens with headless Chromium.
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright') // pre-installed globally
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const font = readFileSync(join(root, 'node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2')).toString('base64')
const fontFace = `@font-face{font-family:IS;src:url(data:font/woff2;base64,${font}) format('woff2');font-style:italic}`

const mark = (size, color, stroke) => {
  const s = size, c = s * 0.13, w = s * 0.5, h = s * 0.62, x = (s - w) / 2, y = (s - h) / 2
  const p = [
    `M${x} ${y + c}V${y}H${x + c}`, `M${x + w - c} ${y}H${x + w}V${y + c}`,
    `M${x + w} ${y + h - c}V${y + h}H${x + w - c}`, `M${x + c} ${y + h}H${x}V${y + h - c}`,
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><g fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round">${p.map((d) => `<path d="${d}"/>`).join('')}</g></svg>`
}

const iconHtml = (size, pad = 0) => `<html><head><style>${fontFace}
body{margin:0;width:${size}px;height:${size}px;background:#141312;display:grid;place-items:center;position:relative;overflow:hidden}
.g{position:absolute;inset:0;background:radial-gradient(120% 90% at 30% 15%,#2a2723 0%,#141312 60%)}
.m{position:absolute;inset:${pad}px;display:grid;place-items:center}
.b{position:absolute;font-family:IS;font-style:italic;color:#efe7d8;font-size:${(size - pad * 2) * 0.42}px;line-height:1;transform:translate(-2%,-3%)}
</style></head><body><div class="g"></div><div class="m">${mark(size - pad * 2, '#c9ac78', (size - pad * 2) * 0.022)}<span class="b">B</span></div></body></html>`

const splashHtml = (w, h, dark) => `<html><head><style>${fontFace}
body{margin:0;width:${w}px;height:${h}px;background:${dark ? '#0d0d0c' : '#f5f2ec'};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${w * 0.05}px}
.t{font-family:IS;font-style:italic;font-size:${w * 0.1}px;color:${dark ? '#f2efe9' : '#151413'};letter-spacing:-0.01em}
</style></head><body>${mark(w * 0.2, dark ? '#c9ac78' : '#a8864f', w * 0.0035)}<div class="t">Butter Scan</div></body></html>`

const browser = await chromium.launch()
const page = await browser.newPage()
async function shot(html, w, h, out) {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(html)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(root, 'public', out) })
}
await shot(iconHtml(512), 512, 512, 'icons/icon-512.png')
await shot(iconHtml(192), 192, 192, 'icons/icon-192.png')
await shot(iconHtml(180), 180, 180, 'icons/apple-touch-icon.png')
await shot(iconHtml(512, 70), 512, 512, 'icons/icon-maskable-512.png')
await shot(splashHtml(1206, 2622, false), 1206, 2622, 'splash/splash-1206x2622-light.png')
await shot(splashHtml(1206, 2622, true), 1206, 2622, 'splash/splash-1206x2622-dark.png')
writeFileSync(join(root, 'public/icons/icon.svg'), mark(64, '#a8864f', 2.4).replace('<g', '<rect width="64" height="64" rx="14" fill="#141312"/><g'))
await browser.close()
console.log('icons ok')
