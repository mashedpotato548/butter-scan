// Copies the heavy runtime assets (OpenCV, Tesseract core + French data) from
// node_modules into public/ so they are served from our own origin and work offline.
import { cpSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nm = (p) => join(root, 'node_modules', p)
const pub = (p) => join(root, 'public', p)

const copies = [
  [nm('@techstark/opencv-js/dist/opencv.js'), pub('vendor/opencv.js')],
  [nm('tesseract.js/dist/worker.min.js'), pub('tesseract/worker.min.js')],
  [nm('@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz'), pub('tesseract/lang/fra.traineddata.gz')],
]
for (const f of ['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm', 'tesseract-core', 'tesseract-core-simd', 'tesseract-core-relaxedsimd']) {
  copies.push([nm(`tesseract.js-core/${f}.wasm.js`), pub(`tesseract/${f}.wasm.js`)])
}
for (const [from, to] of copies) {
  if (!existsSync(from)) throw new Error(`Missing ${from}`)
  mkdirSync(dirname(to), { recursive: true })
  cpSync(from, to)
}
console.log(`vendor: ${copies.length} files copied`)
