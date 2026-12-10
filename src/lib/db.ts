import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Doc, Folder, Page, Signature } from './types'

interface Schema extends DBSchema {
  docs: { key: string; value: Doc }
  pages: { key: string; value: Page; indexes: { byDoc: string } }
  blobs: { key: string; value: Blob }
  folders: { key: string; value: Folder }
  signatures: { key: string; value: Signature }
  kv: { key: string; value: unknown }
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null

export function db() {
  dbp ??= openDB<Schema>('butter-scan', 1, {
    upgrade(d) {
      d.createObjectStore('docs', { keyPath: 'id' })
      const pages = d.createObjectStore('pages', { keyPath: 'id' })
      pages.createIndex('byDoc', 'docId')
      d.createObjectStore('blobs')
      d.createObjectStore('folders', { keyPath: 'id' })
      d.createObjectStore('signatures', { keyPath: 'id' })
      d.createObjectStore('kv')
    },
  })
  return dbp
}

export const uid = () =>
  (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).replace(/-/g, '').slice(0, 20)

// ---- blobs (with a small in-memory cache of object URLs) -----------------------

const urlCache = new Map<string, string>()
const blobCache = new Map<string, Blob>()

export async function putBlob(blob: Blob, key = uid()): Promise<string> {
  await (await db()).put('blobs', blob, key)
  blobCache.set(key, blob)
  return key
}

export async function getBlob(key: string): Promise<Blob | undefined> {
  const c = blobCache.get(key)
  if (c) return c
  const b = await (await db()).get('blobs', key)
  if (b) {
    blobCache.set(key, b)
    if (blobCache.size > 80) blobCache.delete(blobCache.keys().next().value!)
  }
  return b
}

export async function blobUrl(key: string): Promise<string | null> {
  const u = urlCache.get(key)
  if (u) return u
  const b = await getBlob(key)
  if (!b) return null
  const url = URL.createObjectURL(b)
  urlCache.set(key, url)
  return url
}

export async function deleteBlobs(keys: (string | null | undefined)[]) {
  const d = await db()
  const tx = d.transaction('blobs', 'readwrite')
  for (const k of keys) {
    if (!k) continue
    tx.store.delete(k)
    blobCache.delete(k)
    const u = urlCache.get(k)
    if (u) { URL.revokeObjectURL(u); urlCache.delete(k) }
  }
  await tx.done
}

// ---- records ------------------------------------------------------------------

export const docs = {
  async all() { return (await db()).getAll('docs') },
  async get(id: string) { return (await db()).get('docs', id) },
  async put(d: Doc) { await (await db()).put('docs', $snapshot(d)) },
  async delete(doc: Doc) {
    const ps = await pages.ofDoc(doc)
    for (const p of ps) await pages.delete(p)
    await (await db()).delete('docs', doc.id)
  },
}

export const pages = {
  async get(id: string) { return (await db()).get('pages', id) },
  async put(p: Page) { await (await db()).put('pages', $snapshot(p)) },
  async ofDoc(doc: Doc): Promise<Page[]> {
    const d = await db()
    const ps = await Promise.all(doc.pageIds.map((id) => d.get('pages', id)))
    return ps.filter(Boolean) as Page[]
  },
  async delete(p: Page) {
    await deleteBlobs([p.originalKey, p.processedKey, p.thumbKey])
    await (await db()).delete('pages', p.id)
  },
}

export const folders = {
  async all() { return (await db()).getAll('folders') },
  async put(f: Folder) { await (await db()).put('folders', $snapshot(f)) },
  async delete(id: string) { await (await db()).delete('folders', id) },
}

export const signatures = {
  async all() { return (await db()).getAll('signatures') },
  async put(s: Signature) { await (await db()).put('signatures', $snapshot(s)) },
  async delete(s: Signature) {
    await deleteBlobs([s.key])
    await (await db()).delete('signatures', s.id)
  },
}

export const kv = {
  async get<T>(k: string) { return (await (await db()).get('kv', k)) as T | undefined },
  async set(k: string, v: unknown) { await (await db()).put('kv', $snapshot(v), k) },
}

/** Svelte $state proxies can't be structured-cloned: store plain copies. */
function $snapshot<T>(v: T): T {
  return JSON.parse(JSON.stringify(v))
}
