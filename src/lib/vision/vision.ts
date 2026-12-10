import type { FilterId, Quad } from '../types'
import VisionWorker from './vision.worker.ts?worker'

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void }

class Rpc {
  private worker: Worker | null = null
  private seq = 0
  private pending = new Map<number, Pending>()

  private get w() {
    if (!this.worker) {
      this.worker = new VisionWorker()
      this.worker.onmessage = (e) => {
        const { id, result, error } = e.data
        const p = this.pending.get(id)
        if (!p) return
        this.pending.delete(id)
        if (error) p.reject(new Error(error))
        else p.resolve(result)
      }
    }
    return this.worker
  }

  call<T>(type: string, payload?: unknown, transfer: Transferable[] = []): Promise<T> {
    const id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      this.w.postMessage({ id, type, payload }, transfer)
    })
  }
}

const rpc = new Rpc()

/** Svelte $state proxies cannot be posted to a worker: send plain copies. */
const plain = <T>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)))
let ready: Promise<void> | null = null

export const vision = {
  /** Starts loading OpenCV in the background. */
  warmup() {
    ready ??= rpc.call<void>('init')
    return ready
  },
  detect(image: ImageData, mode: 'doc' | 'id') {
    return rpc.call<Quad | null>('detect', { image, mode }, [image.data.buffer])
  },
  ingest(args: {
    bitmap?: ImageBitmap
    blob?: Blob
    key: string
    mode: 'doc' | 'id'
    hint: Quad | null
    guide?: { x: number; y: number; w: number; h: number } | null
    filter: FilterId
    detect: boolean
    forceAspect?: number
  }) {
    return rpc.call<{ original: Blob; processed: Blob; thumb: Blob; width: number; height: number; quad: Quad | null }>(
      'ingest',
      { ...args, hint: plain(args.hint), guide: plain(args.guide) },
      args.bitmap ? [args.bitmap] : [],
    )
  },
  process(args: {
    key: string
    original: Blob
    quad: Quad | null
    filter: FilterId
    rotation: number
    forceAspect?: number
    maxSide: number
  }) {
    return rpc.call<{ processed: Blob; thumb: Blob; width: number; height: number }>('process', { ...args, quad: plain(args.quad) })
  },
  previews(args: {
    key: string
    original: Blob
    quad: Quad | null
    rotation: number
    forceAspect?: number
    filters: FilterId[]
    size: number
  }) {
    return rpc.call<{ filter: FilterId; blob: Blob }[]>('previews', { ...args, quad: plain(args.quad), filters: [...args.filters] })
  },
  detectStill(blob: Blob, mode: 'doc' | 'id') {
    return rpc.call<Quad | null>('detectStill', { blob, mode })
  },
}
