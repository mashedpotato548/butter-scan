import { tick } from 'svelte'
import { docs as docsDb, folders as foldersDb, kv, pages as pagesDb, putBlob, signatures as sigDb, uid, getBlob, deleteBlobs } from './db'
import { defaultSettings, type Doc, type FilterId, type Folder, type Layout, type Page, type Quad, type Rotation, type Settings, type Signature, ID_ASPECT } from './types'
import { vision } from './vision/vision'
import { autoName } from './format'

// ---- navigation -------------------------------------------------------------

export type Screen =
  | { name: 'library' }
  | { name: 'camera'; mode: 'doc' | 'id'; appendTo?: string }
  | { name: 'doc'; id: string; page?: number }
  | { name: 'crop'; docId: string; pageId: string }
  | { name: 'annotate'; docId: string; pageId: string; tool: 'signature' | 'redact' }
  | { name: 'settings' }
  | { name: 'signatures' }

export const nav = $state({
  stack: [{ name: 'library' }] as Screen[],
  dir: 1 as 1 | 0 | -1,
  /** leave transitions run instantly (a view transition animates instead) */
  instant: false,
  /** id of the document morphing between its index card and its open page */
  morph: null as string | null,
  /** true while a view transition is running: layer slides are disabled */
  vt: false,
  /** set by the edge-swipe gesture so the pop doesn't morph */
  swiping: false,
})

const canMorph = () =>
  typeof document !== 'undefined' &&
  'startViewTransition' in document &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches

let morphReady: (() => void) | null = null
/** Called by the document view once its first page image is painted. */
export function morphPainted() {
  morphReady?.()
  morphReady = null
}

async function withMorph(id: string, change: () => void, waitPaint: boolean) {
  nav.morph = id
  await tick()
  nav.vt = true
  const vt = (document as Document & { startViewTransition: (cb: () => Promise<void>) => { finished: Promise<void> } }).startViewTransition(
    async () => {
      change()
      await tick()
      if (waitPaint) await Promise.race([new Promise<void>((r) => (morphReady = r)), new Promise((r) => setTimeout(r, 320))])
    },
  )
  try {
    await vt.finished
  } finally {
    nav.vt = false
    nav.instant = false
    nav.morph = null
  }
}

export function push(s: Screen) {
  nav.dir = 1
  nav.stack.push(s)
  history.pushState({ depth: nav.stack.length }, '')
}

/** Opens a document from the index: its card grows into the open page. */
export function openDoc(id: string) {
  const s: Screen = { name: 'doc', id }
  if (!canMorph()) return push(s)
  void withMorph(
    id,
    () => {
      nav.dir = 0
      nav.stack.push(s)
      history.pushState({ depth: nav.stack.length }, '')
    },
    true,
  )
}

export function pop() {
  if (nav.stack.length <= 1) return
  history.back()
}
/** Replace the top screen; the new screen appears instantly underneath. */
export function replace(s: Screen) {
  nav.dir = 0
  nav.stack[nav.stack.length - 1] = s
}
export function initHistory() {
  history.replaceState({ depth: 1 }, '')
  window.addEventListener('popstate', (e) => {
    const depth = (e.state?.depth as number) ?? 1
    if (depth < nav.stack.length) {
      const leaving = nav.stack[nav.stack.length - 1]
      const below = nav.stack[depth - 1]
      const morph = leaving.name === 'doc' && below?.name === 'library' && depth === nav.stack.length - 1 && !nav.swiping && canMorph()
      nav.swiping = false
      if (morph) {
        void withMorph(
          (leaving as { id: string }).id,
          () => {
            nav.dir = -1
            nav.instant = true
            nav.stack.length = Math.max(1, depth)
          },
          false,
        )
        return
      }
      nav.dir = -1
      nav.stack.length = Math.max(1, depth)
    } else if (depth > nav.stack.length) {
      // forward navigation is not supported: rewind
      history.back()
    }
  })
}
export const top = () => nav.stack[nav.stack.length - 1]

// ---- toasts -------------------------------------------------------------------

export const toasts = $state({ list: [] as { id: number; text: string }[] })
let toastSeq = 0
export function toast(text: string) {
  const id = ++toastSeq
  toasts.list.push({ id, text })
  setTimeout(() => (toasts.list = toasts.list.filter((t) => t.id !== id)), 2600)
}

// ---- data ---------------------------------------------------------------------

export const app = $state({
  ready: false,
  docs: [] as Doc[],
  folders: [] as Folder[],
  signatures: [] as Signature[],
  settings: { ...defaultSettings } as Settings,
  /** bumps when page images change so thumbnails refresh */
  rev: 0,
  ocrBusy: new Set<string>() as Set<string>,
})

export async function loadAll() {
  const [d, f, s, st] = await Promise.all([docsDb.all(), foldersDb.all(), sigDb.all(), kv.get<Settings>('settings')])
  app.docs = d.sort((a, b) => b.updatedAt - a.updatedAt)
  app.folders = f.sort((a, b) => a.createdAt - b.createdAt)
  app.signatures = s.sort((a, b) => b.createdAt - a.createdAt)
  app.settings = { ...defaultSettings, ...(st ?? {}) }
  app.ready = true
}

export function saveSettings() {
  return kv.set('settings', app.settings)
}

export const getDoc = (id: string) => app.docs.find((d) => d.id === id)

async function saveDoc(doc: Doc) {
  doc.updatedAt = Date.now()
  await docsDb.put(doc)
  const i = app.docs.findIndex((d) => d.id === doc.id)
  if (i >= 0) app.docs[i] = doc
  else app.docs.unshift(doc)
  app.docs.sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Result of a capture, kept in memory until the document is saved. */
export interface Captured {
  original: Blob
  processed: Blob
  thumb: Blob
  quad: Quad | null
  width: number
  height: number
  filter: FilterId
  forceAspect?: number
}

export async function addPages(caps: Captured[], opts: { appendTo?: string; kind?: 'document' | 'idcard'; name?: string }) {
  let doc = opts.appendTo ? getDoc(opts.appendTo) : undefined
  if (!doc) {
    const kind = opts.kind ?? 'document'
    doc = {
      id: uid(),
      name: opts.name ?? autoName(kind),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      folderId: null,
      pageIds: [],
      layout: kind === 'idcard' ? 'idcard' : 'pages',
      kind,
      coverKey: null,
      searchText: '',
    }
  } else doc = { ...doc, pageIds: [...doc.pageIds] }
  for (const c of caps) {
    const page: Page = {
      id: uid(),
      docId: doc.id,
      originalKey: await putBlob(c.original),
      processedKey: await putBlob(c.processed),
      thumbKey: await putBlob(c.thumb),
      quad: c.quad,
      filter: c.filter,
      rotation: 0,
      forceAspect: c.forceAspect,
      width: c.width,
      height: c.height,
      overlays: [],
      ocr: null,
    }
    await pagesDb.put(page)
    doc.pageIds.push(page.id)
  }
  await refreshCover(doc)
  await saveDoc(doc)
  queueOcr(doc.id)
  return doc
}

async function refreshCover(doc: Doc) {
  const first = doc.pageIds[0] ? await pagesDb.get(doc.pageIds[0]) : undefined
  doc.coverKey = first?.thumbKey ?? null
}

export async function updatePage(
  doc: Doc,
  page: Page,
  change: Partial<Pick<Page, 'quad' | 'filter' | 'rotation'>>,
) {
  const next: Page = { ...page, ...change, overlays: [...page.overlays] }
  const original = await getBlob(page.originalKey)
  if (!original) throw new Error('Image introuvable')
  const r = await vision.process({
    key: page.originalKey,
    original,
    quad: next.quad,
    filter: next.filter,
    rotation: next.rotation,
    forceAspect: next.forceAspect,
    maxSide: next.forceAspect ? 2000 : 3200,
  })
  const geometryChanged = 'quad' in change || 'rotation' in change
  if ('rotation' in change && change.rotation !== page.rotation) {
    const steps = (((change.rotation! - page.rotation) % 360) + 360) % 360 / 90
    next.overlays = next.overlays.map((o) => {
      let { x, y, w, h } = o
      for (let i = 0; i < steps; i++) [x, y, w, h] = [1 - (y + h), x, h, w]
      return { ...o, x, y, w, h }
    })
  }
  if ('quad' in change) next.overlays = []
  const oldKeys = [page.processedKey, page.thumbKey]
  next.processedKey = await putBlob(r.processed)
  next.thumbKey = await putBlob(r.thumb)
  next.width = r.width
  next.height = r.height
  if (geometryChanged) next.ocr = null
  await pagesDb.put(next)
  await deleteBlobs(oldKeys)
  const d = { ...doc, pageIds: [...doc.pageIds] }
  await refreshCover(d)
  if (geometryChanged) d.searchText = ''
  await saveDoc(d)
  app.rev++
  if (geometryChanged) queueOcr(d.id)
  return next
}

export async function savePage(page: Page) {
  await pagesDb.put(page)
  app.rev++
}

export async function renameDoc(doc: Doc, name: string) {
  await saveDoc({ ...doc, name: name.trim() || doc.name })
}

export async function setLayout(doc: Doc, layout: Layout) {
  await saveDoc({ ...doc, layout })
}

export async function moveDoc(doc: Doc, folderId: string | null) {
  await saveDoc({ ...doc, folderId })
}

export async function deleteDoc(doc: Doc) {
  await docsDb.delete(doc)
  app.docs = app.docs.filter((d) => d.id !== doc.id)
}

export async function reorderPages(doc: Doc, pageIds: string[]) {
  const d = { ...doc, pageIds }
  await refreshCover(d)
  await saveDoc(d)
  app.rev++
}

export async function deletePages(doc: Doc, ids: string[]) {
  const remaining = doc.pageIds.filter((id) => !ids.includes(id))
  for (const id of ids) {
    const p = await pagesDb.get(id)
    if (p) await pagesDb.delete(p)
  }
  if (remaining.length === 0) {
    await deleteDoc(doc)
    return null
  }
  const d = { ...doc, pageIds: remaining }
  await refreshCover(d)
  await saveDoc(d)
  app.rev++
  return d
}

/** Copies pages (with fresh blobs) into a new document. */
async function clonePages(src: Page[], docId: string): Promise<string[]> {
  const ids: string[] = []
  for (const p of src) {
    const [o, pr, t] = await Promise.all([getBlob(p.originalKey), getBlob(p.processedKey), getBlob(p.thumbKey)])
    if (!o || !pr || !t) continue
    const np: Page = {
      ...p,
      id: uid(),
      docId,
      originalKey: await putBlob(o),
      processedKey: await putBlob(pr),
      thumbKey: await putBlob(t),
      overlays: p.overlays.map((x) => ({ ...x })),
    }
    await pagesDb.put(np)
    ids.push(np.id)
  }
  return ids
}

export async function mergeDocs(list: Doc[]) {
  const id = uid()
  const pageIds: string[] = []
  for (const d of list) pageIds.push(...(await clonePages(await pagesDb.ofDoc(d), id)))
  const doc: Doc = {
    id,
    name: `Fusion – ${list[0].name}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    folderId: list[0].folderId,
    pageIds,
    layout: 'pages',
    kind: 'document',
    coverKey: null,
    searchText: list.map((d) => d.searchText).join('\n'),
  }
  await refreshCover(doc)
  await saveDoc(doc)
  return doc
}

export async function extractPages(doc: Doc, ids: string[]) {
  const id = uid()
  const src = (await pagesDb.ofDoc(doc)).filter((p) => ids.includes(p.id))
  const nd: Doc = {
    id,
    name: `${doc.name} (extrait)`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    folderId: doc.folderId,
    pageIds: await clonePages(src, id),
    layout: 'pages',
    kind: 'document',
    coverKey: null,
    searchText: '',
  }
  await refreshCover(nd)
  await saveDoc(nd)
  queueOcr(nd.id)
  return nd
}

export async function createFolder(name: string) {
  const f: Folder = { id: uid(), name: name.trim(), createdAt: Date.now() }
  await foldersDb.put(f)
  app.folders.push(f)
  return f
}

export async function renameFolder(f: Folder, name: string) {
  const nf = { ...f, name: name.trim() || f.name }
  await foldersDb.put(nf)
  app.folders = app.folders.map((x) => (x.id === f.id ? nf : x))
}

export async function deleteFolder(f: Folder) {
  for (const d of app.docs.filter((d) => d.folderId === f.id)) await moveDoc(d, null)
  await foldersDb.delete(f.id)
  app.folders = app.folders.filter((x) => x.id !== f.id)
}

export async function addSignature(png: Blob, width: number, height: number) {
  const s: Signature = { id: uid(), key: await putBlob(png), width, height, createdAt: Date.now() }
  await sigDb.put(s)
  app.signatures.unshift(s)
  return s
}

export async function removeSignature(s: Signature) {
  await sigDb.delete(s)
  app.signatures = app.signatures.filter((x) => x.id !== s.id)
}

// ---- OCR queue -------------------------------------------------------------------

const ocrQueue: string[] = []
let ocrRunning = false

export function queueOcr(docId: string, force = false) {
  if (!force && !app.settings.ocrAuto) return
  if (!ocrQueue.includes(docId)) ocrQueue.push(docId)
  void runOcr()
}

async function runOcr() {
  if (ocrRunning) return
  ocrRunning = true
  const { recognize } = await import('./ocr')
  try {
    while (ocrQueue.length) {
      const id = ocrQueue.shift()!
      let doc = getDoc(id)
      if (!doc) continue
      app.ocrBusy.add(id)
      app.ocrBusy = new Set(app.ocrBusy)
      for (const pid of doc.pageIds) {
        const p = await pagesDb.get(pid)
        if (!p || p.ocr) continue
        const blob = await getBlob(p.processedKey)
        if (!blob) continue
        try {
          const res = await recognize(blob)
          const fresh = await pagesDb.get(pid)
          if (fresh && fresh.processedKey === p.processedKey) await pagesDb.put({ ...fresh, ocr: res })
        } catch (e) {
          console.warn('OCR', e)
        }
      }
      doc = getDoc(id)
      if (doc) {
        const ps = await pagesDb.ofDoc(doc)
        const text = ps.map((p) => p.ocr?.text ?? '').join('\n')
        await docsDb.put({ ...doc, searchText: text })
        const i = app.docs.findIndex((d) => d.id === id)
        if (i >= 0) app.docs[i] = { ...app.docs[i], searchText: text }
      }
      app.ocrBusy.delete(id)
      app.ocrBusy = new Set(app.ocrBusy)
      app.rev++
    }
  } finally {
    ocrRunning = false
  }
}

export async function ocrPage(page: Page): Promise<Page> {
  if (page.ocr) return page
  const { recognize } = await import('./ocr')
  const blob = await getBlob(page.processedKey)
  if (!blob) return page
  const res = await recognize(blob)
  const np = { ...page, ocr: res }
  await pagesDb.put(np)
  return np
}

export { ID_ASPECT }
export type { Rotation }
