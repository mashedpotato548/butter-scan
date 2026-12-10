const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const shortFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

export function autoName(kind: 'document' | 'idcard', d = new Date()) {
  const base = kind === 'idcard' ? "Pièce d'identité" : 'Scan'
  return `${base} – ${dateFmt.format(d)} ${timeFmt.format(d)}`
}

export function relDate(ts: number) {
  const d = new Date(ts)
  const now = new Date()
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5)
  if (days === 0) return `Aujourd'hui, ${timeFmt.format(d)}`
  if (days === 1) return 'Hier'
  if (d.getFullYear() === new Date().getFullYear()) return shortFmt.format(d)
  return dateFmt.format(d)
}

export function bytes(n: number) {
  if (n < 1024) return `${n} o`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`
}

export function fileName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Document'
}

export function plural(n: number, one: string, many = one + 's') {
  return `${n} ${n > 1 ? many : one}`
}
