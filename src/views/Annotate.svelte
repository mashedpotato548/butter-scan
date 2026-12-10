<script lang="ts">
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import Icon from '../components/Icon.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import { app, pop, push, savePage, toast } from '../lib/state.svelte'
  import { pages as pagesDb, blobUrl, uid } from '../lib/db'
  import { haptic } from '../lib/haptics'
  import type { Overlay, Page, Signature } from '../lib/types'

  let { screen }: { screen: { docId: string; pageId: string; tool: 'signature' | 'redact' } } = $props()

  let page = $state<Page | null>(null)
  let overlays = $state<Overlay[]>([])
  let selectedId = $state<string | null>(null)
  let area: HTMLDivElement | undefined = $state()
  let aw = $state(0)
  let ah = $state(0)
  let sigUrls = $state<Record<string, string>>({})
  // svelte-ignore state_referenced_locally
  const tool = screen.tool

  onMount(() => {
    ;(async () => {
      page = (await pagesDb.get(screen.pageId)) ?? null
      if (!page) return
      overlays = page.overlays.map((o) => ({ ...o }))
      for (const s of app.signatures) { const u = await blobUrl(s.key); if (u) sigUrls[s.id] = u }
      const existing = overlays.find((o) => o.kind === 'signature')
      if (tool === 'signature') {
        if (existing) selectedId = existing.id
        else if (app.signatures[0]) addSignature(app.signatures[0])
      }
    })()
    const ro = new ResizeObserver(() => { if (area) { aw = area.clientWidth; ah = area.clientHeight } })
    if (area) ro.observe(area)
    return () => ro.disconnect()
  })

  // signatures created while this screen is open (via the + button)
  $effect(() => {
    for (const s of app.signatures) if (!sigUrls[s.id]) blobUrl(s.key).then((u) => { if (u) sigUrls[s.id] = u })
  })

  const box = $derived.by(() => {
    if (!page || !aw || !ah) return { x: 0, y: 0, w: 0, h: 0 }
    const s = Math.min((aw - 32) / page.width, (ah - 32) / page.height)
    const w = page.width * s, h = page.height * s
    return { x: (aw - w) / 2, y: (ah - h) / 2, w, h }
  })

  function addSignature(s: Signature) {
    if (!page) return
    haptic()
    const w = 0.36
    const h = (w * (s.height / s.width) * page.width) / page.height
    const o: Overlay = { id: uid(), kind: 'signature', signatureId: s.id, x: 0.5 - w / 2, y: 0.72 - h / 2, w, h }
    // replace the signature currently selected rather than stacking duplicates
    const sel = overlays.find((x) => x.id === selectedId && x.kind === 'signature')
    if (sel) {
      const nh = (sel.w * (s.height / s.width) * page.width) / page.height
      overlays = overlays.map((x) => (x.id === sel.id ? { ...x, signatureId: s.id, h: nh } : x))
    } else {
      overlays = [...overlays, o]
      selectedId = o.id
    }
  }

  // ---- gestures --------------------------------------------------------------------
  type Mode = { kind: 'move' | 'resize' | 'draw'; id: string; sx: number; sy: number; orig: Overlay }
  let g: Mode | null = null
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

  function rel(e: PointerEvent) {
    const r = area!.getBoundingClientRect()
    return { x: (e.clientX - r.left - box.x) / box.w, y: (e.clientY - r.top - box.y) / box.h }
  }

  function startMove(e: PointerEvent, o: Overlay, kind: 'move' | 'resize') {
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    selectedId = o.id
    const p = rel(e)
    g = { kind, id: o.id, sx: p.x, sy: p.y, orig: { ...o } }
  }

  function startDraw(e: PointerEvent) {
    if (tool !== 'redact') { selectedId = null; return }
    const p = rel(e)
    if (p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1) { selectedId = null; return }
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    const o: Overlay = { id: uid(), kind: 'redact', x: p.x, y: p.y, w: 0, h: 0 }
    overlays = [...overlays, o]
    selectedId = o.id
    g = { kind: 'draw', id: o.id, sx: p.x, sy: p.y, orig: { ...o } }
  }

  function onMove(e: PointerEvent) {
    if (!g) return
    const p = rel(e)
    const dx = p.x - g.sx, dy = p.y - g.sy
    const o = g.orig
    let n: Overlay
    if (g.kind === 'move') {
      n = { ...o, x: Math.max(-o.w / 2, Math.min(1 - o.w / 2, o.x + dx)), y: Math.max(-o.h / 2, Math.min(1 - o.h / 2, o.y + dy)) }
    } else if (g.kind === 'resize') {
      if (o.kind === 'signature') {
        const w = Math.max(0.06, Math.min(1, o.w + dx))
        n = { ...o, w, h: (o.h * w) / o.w }
      } else n = { ...o, w: Math.max(0.01, o.w + dx), h: Math.max(0.006, o.h + dy) }
    } else {
      const x0 = Math.min(g.sx, clamp01(p.x)), y0 = Math.min(g.sy, clamp01(p.y))
      n = { ...o, x: x0, y: y0, w: Math.abs(clamp01(p.x) - g.sx), h: Math.abs(clamp01(p.y) - g.sy) }
    }
    overlays = overlays.map((x) => (x.id === n.id ? n : x))
  }

  function onUp() {
    if (g?.kind === 'draw') {
      const o = overlays.find((x) => x.id === g!.id)
      if (o && (o.w < 0.01 || o.h < 0.005)) { overlays = overlays.filter((x) => x.id !== o.id); selectedId = null }
      else haptic()
    }
    g = null
  }

  function remove(id: string) {
    haptic()
    overlays = overlays.filter((o) => o.id !== id)
    selectedId = null
  }

  async function save() {
    if (!page) return
    await savePage({ ...page, overlays: $state.snapshot(overlays) as Overlay[] })
    haptic('success')
    pop()
  }

  const visible = $derived(overlays.filter((o) => o.w > 0))
</script>

<div class="ann">
  <header>
    <button class="link" onclick={pop}>Annuler</button>
    <span class="serif ttl">{tool === 'signature' ? 'Signer' : 'Masquer'}</span>
    <button class="link strong" onclick={save}>OK</button>
  </header>

  <div
    class="area"
    bind:this={area}
    onpointerdown={startDraw}
    onpointermove={onMove}
    onpointerup={onUp}
    onpointercancel={onUp}
    role="presentation"
  >
    {#if page && box.w}
      <div class="page" style:left="{box.x}px" style:top="{box.y}px" style:width="{box.w}px" style:height="{box.h}px">
        <BlobImg key={page.processedKey} fit="contain" />
        {#each visible as o (o.id)}
          <div
            class="ov {o.kind}"
            class:sel={selectedId === o.id}
            class:locked={o.kind !== tool}
            style:left="{o.x * 100}%"
            style:top="{o.y * 100}%"
            style:width="{o.w * 100}%"
            style:height="{o.h * 100}%"
            onpointerdown={(e) => { if (o.kind === tool) startMove(e, o, 'move'); else e.stopPropagation() }}
            role="presentation"
          >
            {#if o.kind === 'signature' && o.signatureId && sigUrls[o.signatureId]}
              <img src={sigUrls[o.signatureId]} alt="" draggable="false" />
            {/if}
            {#if selectedId === o.id && o.kind === tool}
              <button class="del" onpointerdown={(e) => e.stopPropagation()} onclick={() => remove(o.id)} aria-label="Supprimer" transition:fade={{ duration: 150 }}><Icon name="close" size={14} stroke={2} /></button>
              <span class="rs" onpointerdown={(e) => startMove(e, o, 'resize')} role="presentation"></span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <footer>
    {#if tool === 'signature'}
      <div class="sigs">
        {#each app.signatures as s (s.id)}
          <button class="sig" onclick={() => addSignature(s)}>
            {#if sigUrls[s.id]}<img src={sigUrls[s.id]} alt="Signature" />{/if}
          </button>
        {/each}
        <button class="sig new" onclick={() => push({ name: 'signatures' })} aria-label="Gérer les signatures"><Icon name="plus" size={22} /></button>
      </div>
      <p class="tip">Déplacez la signature, ajustez sa taille par le coin, ou touchez-en une autre.</p>
    {:else}
      <p class="tip">Glissez sur la page pour masquer une zone (IBAN, n° de sécurité sociale…).<br />Le masque est définitif dans le PDF envoyé.</p>
    {/if}
  </footer>
</div>

<style>
  .ann {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-2);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(var(--sat) + 6px) 20px 6px;
    height: calc(var(--sat) + 56px);
    background: var(--bg);
  }
  .ttl {
    font-size: 22px;
  }
  .link {
    font-size: 16px;
    color: var(--ink-2);
    min-width: 60px;
    text-align: left;
  }
  .link.strong {
    color: var(--accent);
    font-weight: 600;
    text-align: right;
  }
  .area {
    position: relative;
    flex: 1;
    touch-action: none;
    overflow: hidden;
  }
  .page {
    position: absolute;
    background: #fff;
    box-shadow: var(--shadow-paper);
  }
  .ov {
    position: absolute;
    touch-action: none;
  }
  .ov.locked {
    pointer-events: none;
  }
  .ov.redact {
    background: #000;
  }
  .ov.redact.sel {
    outline: 1.5px solid var(--accent);
    outline-offset: 2px;
  }
  .ov.signature.sel {
    outline: 1px dashed var(--accent);
    outline-offset: 4px;
  }
  .ov img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    pointer-events: none;
  }
  .del {
    position: absolute;
    top: -14px;
    left: -14px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--ink);
    color: var(--bg);
    display: grid;
    place-items: center;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  }
  .rs {
    position: absolute;
    right: -14px;
    bottom: -14px;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--accent);
    border: 3px solid var(--surface-2);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
    touch-action: none;
  }
  footer {
    background: var(--bg);
    padding: 14px 20px calc(var(--sab) + 16px);
  }
  .sigs {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    padding-bottom: 6px;
  }
  .sig {
    flex: 0 0 auto;
    width: 110px;
    height: 56px;
    border-radius: 12px;
    background: #fff;
    box-shadow: inset 0 0 0 1px var(--line-2);
    display: grid;
    place-items: center;
    padding: 6px 10px;
  }
  .sig img {
    max-width: 100%;
    max-height: 100%;
  }
  .sig.new {
    width: 56px;
    background: transparent;
    color: var(--ink-2);
  }
  .tip {
    font-size: 12.5px;
    color: var(--ink-3);
    text-align: center;
    margin: 8px 0 0;
    line-height: 1.5;
  }
</style>
