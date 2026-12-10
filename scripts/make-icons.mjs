// Renders the app icons and iPhone launch screens with headless Chromium.
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright') // pre-installed globally
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const font = readFileSync(join(root, 'node_modules/@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-opsz-normal.woff2')).toString('base64')
const fontFace = `@font-face{font-family:BM;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:400 900}`

const INK = '#111111', STONE = '#ecebe8'

// ink ground, a white sheet drawn by a hairline, a Bodoni B at its heart
const iconHtml = (size, pad = 0) => {
  const s = size - pad * 2
  return `<html><head><style>${fontFace}
body{margin:0;width:${size}px;height:${size}px;background:${INK};display:grid;place-items:center}
.sh{width:${s * 0.46}px;height:${s * 0.65}px;box-shadow:inset 0 0 0 ${Math.max(1, s * 0.006)}px rgba(255,255,255,.55);display:grid;place-items:center}
.b{font-family:BM;font-variation-settings:'opsz' 96;font-weight:400;font-size:${s * 0.5}px;line-height:1;color:#fff;transform:translateY(-3%)}
</style></head><body><div class="sh"><span class="b">B</span></div></body></html>`
}

const splashHtml = (w, h, dark) => `<html><head><style>${fontFace}
body{margin:0;width:${w}px;height:${h}px;background:${dark ? '#161615' : STONE};display:grid;place-items:center}
.t{font-family:BM;font-variation-settings:'opsz' 96;font-weight:400;font-size:${w * 0.115}px;letter-spacing:-0.02em;color:${dark ? '#f2f2ef' : INK}}
</style></head><body><div class="t">Butter Scan</div></body></html>`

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
writeFileSync(join(root, 'public/icons/icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${INK}"/><rect x="17.5" y="11.5" width="29" height="41" fill="none" stroke="#fff" stroke-opacity=".55"/><text x="32" y="41" text-anchor="middle" font-family="Bodoni 72,Didot,Georgia,serif" font-size="30" fill="#fff">B</text></svg>`)
await browser.close()
console.log('icons ok')
