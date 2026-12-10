<script lang="ts">
  import { onMount } from 'svelte'
  import Icon from '../components/Icon.svelte'
  import { getDoc, pop, toast, updatePage } from '../lib/state.svelte'
  import { pages as pagesDb, getBlob } from '../lib/db'
  import { vision } from '../lib/vision/vision'
  import { haptic } from '../lib/haptics'
  import type { Page, Quad } from '../lib/types'

  let { screen }: { screen: { docId: string; pageId: string } } = $props()

  let page = $state<Page | null>(null)
  let url = $state<string | null>(null)
  let img: HTMLImageElement | undefined = $state()
  let area: HTMLDivElement | undefined = $state()
  let iw = $state(0)
  let ih = $state(0)
  let aw = $state(0)
  let ah = $state(0)
  let quad = $state<Quad>(full())
  let active = $state<number | null>(null)
  let saving = $state(false)
  let blob: Blob | undefined

  function full(): Quad {
    return [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
  }

  onMount(() => {
    let objectUrl: string | null = null
    ;(async () => {
      page = (await pagesDb.get(screen.pageId)) ?? null
      if (!page) return
      blob = await getBlob(page.originalKey)
      if (!blob) return
      objectUrl = URL.createObjectURL(blob)
      url = objectUrl
      quad = page.quad ? (page.quad.map((p) => ({ ...p })) as Quad) : full()
    })()
    const ro = new ResizeObserver(() => { if (area) { aw = area.clientWidth; ah = area.clientHeight } })
    if (area) ro.observe(area)
    return () => { ro.disconnect(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  })

  // displayed image rect (contain) inside the area, with padding for the handles
  const PAD = 28
  const box = $derived.by(() => {
    if (!iw || !ih || !aw || !ah) return { x: 0, y: 0, w: 0, h: 0 }
    const s = Math.min((aw - PAD * 2) / iw, (ah - PAD * 2) / ih)
    const w = iw * s, h = ih * s
    return { x: (aw - w) / 2, y: (ah - h) / 2, w, h }
  })
  const pts = $derived(quad.map((p) => ({ x: box.x + p.x * box.w, y: box.y + p.y * box.h })))
  const mids = $derived(pts.map((p, i) => { const n = pts[(i + 1) % 4]; return { x: (p.x + n.x) / 2, y: (p.y + n.y) / 2 } }))
  const poly = $derived(pts.map((p) => `${p.x},${p.y}`).join(' '))

  let last = { x: 0, y: 0 }
  function down(e: PointerEvent, i: number) {
    e.preventDefault()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    active = i
    last = { x: e.clientX, y: e.clientY }
    haptic()
  }
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  function move(e: PointerEvent) {
    if (active === null || !box.w) return
    const dx = (e.clientX - last.x) / box.w
    const dy = (e.clientY - last.y) / box.h
    last = { x: e.clientX, y: e.clientY }
    const q = quad.map((p) => ({ ...p })) as Quad
    if (active < 4) {
      q[active] = { x: clamp(q[active].x + dx), y: clamp(q[active].y + dy) }
    } else {
      // edge handle: move both corners of that edge
      const a = active - 4, b = (a + 1) % 4
      q[a] = { x: clamp(q[a].x + dx), y: clamp(q[a].y + dy) }
      q[b] = { x: clamp(q[b].x + dx), y: clamp(q[b].y + dy) }
    }
    quad = q
  }
  function up() { active = null }

  // magnifier loupe
  const LOUPE = 110
  const ZOOM = 2.6
  const focus = $derived(active === null ? null : active < 4 ? pts[active] : mids[active - 4])
  const loupeLeft = $derived(focus && focus.x < aw / 2 ? aw - LOUPE - 16 : 16)

  async function auto() {
    if (!blob) return
    haptic()
    const q = await vision.detectStill(blob, page?.forceAspect ? 'id' : 'doc')
    if (q) quad = q
    else toast('Aucun bord détecté')
  }

  async function save() {
    const doc = getDoc(screen.docId)
    if (!doc || !page) return
    saving = true
    try {
      await updatePage(doc, page, { quad: $state.snapshot(quad) as Quad })
      haptic('success')
      pop()
    } catch {
      toast('Recadrage impossible')
    } finally {
      saving = false
    }
  }
</script>

<div class="crop">
  <header>
    <button class="link" onclick={pop}>Annuler</button>
    <span class="serif ttl">Recadrer</span>
    <button class="link strong" onclick={save} disabled={saving}>{#if saving}<span class="spinner"></span>{:else}OK{/if}</button>
  </header>

  <div class="area" bind:this={area} onpointermove={move} onpointerup={up} onpointercancel={up} role="presentation">
    {#if url}
      <img
        bind:this={img}
        src={url}
        alt=""
        style:left="{box.x}px"
        style:top="{box.y}px"
        style:width="{box.w}px"
        style:height="{box.h}px"
        onload={() => { iw = img!.naturalWidth; ih = img!.naturalHeight }}
      />
      {#if box.w}
        <svg width={aw} height={ah}>
          <defs>
            <mask id="cropmask">
              <rect width="100%" height="100%" fill="white" />
              <polygon points={poly} fill="black" />
            </mask>
          </defs>
          <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="rgba(0,0,0,0.55)" mask="url(#cropmask)" />
          <polygon class="edge" points={poly} />
        </svg>
        {#each mids as m, i (i)}
          <button class="mid" style:left="{m.x}px" style:top="{m.y}px" onpointerdown={(e) => down(e, i + 4)} aria-label="Bord"><span></span></button>
        {/each}
        {#each pts as p, i (i)}
          <button class="handle" class:on={active === i} style:left="{p.x}px" style:top="{p.y}px" onpointerdown={(e) => down(e, i)} aria-label="Coin"><span></span></button>
        {/each}
        {#if focus}
          <div class="loupe" style:left="{loupeLeft}px">
            <div
              class="lens"
              style:background-image="url({url})"
              style:background-size="{box.w * ZOOM}px {box.h * ZOOM}px"
              style:background-position="{-(focus.x - box.x) * ZOOM + LOUPE / 2}px {-(focus.y - box.y) * ZOOM + LOUPE / 2}px"
            ></div>
            <span class="cross"></span>
          </div>
        {/if}
      {/if}
    {:else}
      <div class="center"><div class="spinner"></div></div>
    {/if}
  </div>

  <footer>
    <button class="opt" onclick={() => { haptic(); quad = full() }}><Icon name="grid" size={22} /><span>Tout</span></button>
    <button class="opt" onclick={auto}><Icon name="auto" size={22} /><span>Auto</span></button>
  </footer>
</div>

<style>
  .crop {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: #0b0b0b;
    color: #fff;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(var(--sat) + 6px) 20px 6px;
    height: calc(var(--sat) + 56px);
  }
  .ttl {
    font-size: 22px;
  }
  .link {
    font-size: 16px;
    color: rgba(255, 255, 255, 0.75);
    min-width: 60px;
    text-align: left;
  }
  .link.strong {
    color: #d9bd88;
    font-weight: 600;
    text-align: right;
    display: flex;
    justify-content: flex-end;
  }
  .area {
    position: relative;
    flex: 1;
    touch-action: none;
    overflow: hidden;
  }
  img {
    position: absolute;
    display: block;
  }
  svg {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .edge {
    fill: none;
    stroke: #d9bd88;
    stroke-width: 1.5;
  }
  .handle,
  .mid {
    position: absolute;
    width: 48px;
    height: 48px;
    margin: -24px 0 0 -24px;
    display: grid;
    place-items: center;
    touch-action: none;
  }
  .handle span {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid #d9bd88;
    background: rgba(255, 255, 255, 0.15);
    backdrop-filter: blur(4px);
    transition: transform 0.2s var(--ease-out);
  }
  .handle.on span {
    transform: scale(1.3);
    background: rgba(217, 189, 136, 0.35);
  }
  .mid span {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #d9bd88;
    opacity: 0.85;
  }
  .loupe {
    position: absolute;
    top: 16px;
    width: 110px;
    height: 110px;
    border-radius: 50%;
    overflow: hidden;
    box-shadow: 0 0 0 2px #fff, 0 10px 30px rgba(0, 0, 0, 0.5);
    pointer-events: none;
  }
  .lens {
    width: 100%;
    height: 100%;
    background-repeat: no-repeat;
    background-color: #000;
  }
  .cross::before,
  .cross::after {
    content: '';
    position: absolute;
    background: #d9bd88;
  }
  .cross::before {
    left: 50%;
    top: 35%;
    bottom: 35%;
    width: 1px;
  }
  .cross::after {
    top: 50%;
    left: 35%;
    right: 35%;
    height: 1px;
  }
  .center {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }
  footer {
    display: flex;
    justify-content: center;
    gap: 48px;
    padding: 12px 0 calc(var(--sab) + 16px);
  }
  .opt {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: rgba(255, 255, 255, 0.8);
  }
</style>
