// Renders the app icons and iPhone launch screens with headless Chromium.
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright') // pre-installed globally
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const font = readFileSync(join(root, 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2')).toString('base64')
const fontFace = `@font-face{font-family:AR;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;font-stretch:62% 125%}`

const BUTTER = '#f5da6b', INK = '#121110'

// a white sheet, tilted, carrying a heavy condensed B
const iconHtml = (size, pad = 0) => {
  const s = size - pad * 2
  return `<html><head><style>${fontFace}
body{margin:0;width:${size}px;height:${size}px;background:${BUTTER};position:relative;overflow:hidden}
.sh{position:absolute;left:${pad + s * 0.24}px;top:${pad + s * 0.16}px;width:${s * 0.52}px;height:${s * 0.68}px;background:#fff;border-radius:${s * 0.012}px;
  transform:rotate(-7deg);box-shadow:0 ${s * 0.02}px ${s * 0.05}px rgba(80,60,0,.28);display:grid;place-items:center}
.b{font-family:AR;font-weight:800;font-stretch:62%;font-size:${s * 0.56}px;line-height:1;color:${INK};transform:translateY(-2%)}
</style></head><body><div class="sh"><span class="b">B</span></div></body></html>`
}

const splashHtml = (w, h, dark) => `<html><head><style>${fontFace}
body{margin:0;width:${w}px;height:${h}px;background:${dark ? '#1d1a10' : BUTTER};position:relative;overflow:hidden}
.t{position:absolute;left:${w * 0.06}px;top:${h * 0.09}px;font-family:AR;font-weight:800;font-stretch:62%;font-size:${w * 0.29}px;line-height:.82;color:${dark ? BUTTER : INK}}
.sh{position:absolute;right:${-w * 0.08}px;bottom:${h * 0.12}px;width:${w * 0.62}px;aspect-ratio:1/1.414;background:${dark ? '#f4f1e8' : '#fff'};border-radius:${w * 0.008}px;transform:rotate(8deg);box-shadow:0 30px 80px rgba(60,40,0,.25)}
</style></head><body><div class="t">Butter<br>Scan</div><div class="sh"></div></body></html>`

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
writeFileSync(join(root, 'public/icons/icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${BUTTER}"/><g transform="rotate(-7 32 32)"><rect x="17" y="12" width="30" height="40" rx="1" fill="#fff"/><path d="M26 21h8.5c4 0 6 2 6 5 0 2-1.2 3.4-3 4 2.3.5 3.7 2.2 3.7 4.6 0 3.4-2.4 5.4-6.6 5.4H26zm5 4v5h3c1.5 0 2.4-.9 2.4-2.5S35.5 25 34 25zm0 9v6h3.4c1.7 0 2.7-1 2.7-3s-1-3-2.7-3z" fill="${INK}"/></g></svg>`)
await browser.close()
console.log('icons ok')
