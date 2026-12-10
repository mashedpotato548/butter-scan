export type Pt = { x: number; y: number }
/** Four corners, normalized 0..1 to the source image, ordered TL, TR, BR, BL. */
export type Quad = [Pt, Pt, Pt, Pt]
export type FilterId = 'auto' | 'color' | 'gray' | 'bw' | 'original'
export type Rotation = 0 | 90 | 180 | 270
export type Layout = 'pages' | 'idcard'
export type QualityId = 'light' | 'standard' | 'max'

/** Rect normalized 0..1 to the processed page (after rotation). */
export interface Overlay {
  id: string
  kind: 'signature' | 'redact'
  x: number
  y: number
  w: number
  h: number
  signatureId?: string
}

export interface OcrWord {
  t: string
  /** normalized bbox */
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface OcrResult {
  text: string
  words: OcrWord[]
}

export interface Page {
  id: string
  docId: string
  originalKey: string
  processedKey: string
  thumbKey: string
  quad: Quad | null
  filter: FilterId
  rotation: Rotation
  /** Forced output aspect (long/short), e.g. ID-1 cards. */
  forceAspect?: number
  width: number
  height: number
  overlays: Overlay[]
  ocr?: OcrResult | null
}

export interface Doc {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  folderId: string | null
  pageIds: string[]
  layout: Layout
  kind: 'document' | 'idcard'
  coverKey: string | null
  searchText: string
}

export interface Folder {
  id: string
  name: string
  createdAt: number
}

export interface Signature {
  id: string
  key: string
  width: number
  height: number
  createdAt: number
}

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  defaultFilter: FilterId
  idFilter: FilterId
  autoCapture: boolean
  cameraId: string | null
  quality: QualityId
  maxBytes: number | null
  ocrLayer: boolean
  ocrAuto: boolean
  pageSize: 'a4' | 'fit'
  watermarkText: string
  lock: boolean
  lockCredentialId: string | null
  lockDelay: number
}

export const defaultSettings: Settings = {
  theme: 'system',
  defaultFilter: 'auto',
  idFilter: 'color',
  autoCapture: true,
  cameraId: null,
  quality: 'standard',
  maxBytes: null,
  ocrLayer: true,
  ocrAuto: true,
  pageSize: 'a4',
  watermarkText: 'Copie réservée à un usage unique',
  lock: false,
  lockCredentialId: null,
  lockDelay: 60_000,
}

export const ID_ASPECT = 85.6 / 53.98

export const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'auto', label: 'Magique' },
  { id: 'color', label: 'Couleur' },
  { id: 'gray', label: 'Gris' },
  { id: 'bw', label: 'N&B' },
  { id: 'original', label: 'Original' },
]

export const QUALITIES: Record<QualityId, { label: string; maxSide: number; q: number }> = {
  light: { label: 'Légère', maxSide: 1654, q: 0.66 },
  standard: { label: 'Standard', maxSide: 2339, q: 0.8 },
  max: { label: 'Maximale', maxSide: 3200, q: 0.92 },
}
