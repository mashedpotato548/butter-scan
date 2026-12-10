<script lang="ts">
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import Icon from '../components/Icon.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import { app, pop, addSignature, removeSignature, toast } from '../lib/state.svelte'
  import { haptic } from '../lib/haptics'

  let canvas: HTMLCanvasElement | undefined = $state()
  let ctx: CanvasRenderingContext2D
  let drawing = false
  let empty = $state(true)
  let ink = $state('#141414')
  let dpr = 1
  let pts: { x: number; y: number; t: number }[] = []
  let lastW = 2.4

  onMount(() => {
    const resize = () => {
      if (!canvas) return
      dpr = Math.min(3, window.devicePixelRatio || 1)
      const r = canvas.getBoundingClientRect()
      canvas.width = Math.round(r.width * dpr)
      canvas.height = Math.round(r.height * dpr)
      ctx = canvas.getContext('2d')!
      ctx.scale(dpr, dpr)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      empty = true
    }
    resize()
    const ro = new ResizeObserver(resize)
    if (canvas) ro.observe(canvas)
    return () => ro.disconnect()
  })

  function pos(e: PointerEvent) {
    const r = canvas!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }
  }

  function down(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId)
    drawing = true
    pts = [pos(e)]
    lastW = 2.6
    ctx.fillStyle = ink
    ctx.beginPath()
    ctx.arc(pts[0].x, pts[0].y, 1.2, 0, Math.PI * 2)
    ctx.fill()
  }

  function move(e: PointerEvent) {
    if (!drawing) return
    const events = (e as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents?.() ?? [e]
    for (const ev of events) {
      const p = pos(ev)
      const prev = pts[pts.length - 1]
      const d = Math.hypot(p.x - prev.x, p.y - prev.y)
      if (d < 0.8) continue
      pts.push(p)
      if (pts.length < 3) continue
      // velocity-based width gives a fountain-pen feel
      const v = d / Math.max(1, p.t - prev.t)
      const w = Math.max(1.1, Math.min(3.4, 3.6 - v * 1.5))
      lastW = lastW * 0.7 + w * 0.3
      const [a, b, c] = pts.slice(-3)
      const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const m2 = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 }
      ctx.strokeStyle = ink
      ctx.lineWidth = lastW
      ctx.beginPath()
      ctx.moveTo(m1.x, m1.y)
      ctx.quadraticCurveTo(b.x, b.y, m2.x, m2.y)
      ctx.stroke()
    }
    empty = false
  }

  function up() {
    drawing = false
  }

  function clear() {
    if (!canvas) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    empty = true
    haptic()
  }

  /** Crops to the drawn strokes and exports a transparent PNG. */
  async function save() {
    if (!canvas || empty) return
    const { width: W, height: H } = canvas
    const data = ctx.getImageData(0, 0, W, H).data
    let x0 = W, y0 = H, x1 = 0, y1 = 0
    for (let y = 0; y < H; y += 2)
      for (let x = 0; x < W; x += 2)
        if (data[(y * W + x) * 4 + 3] > 10) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
    const pad = Math.round(8 * dpr)
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad)
    x1 = Math.min(W, x1 + pad); y1 = Math.min(H, y1 + pad)
    const w = x1 - x0, h = y1 - y0
    if (w < 10 || h < 10) return
    const out = document.createElement('canvas')
    out.width = w
    out.height = h
    out.getContext('2d')!.drawImage(canvas, x0, y0, w, h, 0, 0, w, h)
    const blob = await new Promise<Blob>((r) => out.toBlob((b) => r(b!), 'image/png'))
    await addSignature(blob, w, h)
    haptic('success')
    toast('Signature enregistrée')
    clear()
    pop()
  }
</script>

<div class="sigs">
  <header>
    <button class="round quiet" onclick={pop} aria-label="Retour"><Icon name="back" /></button>
    <h1 class="display ttl">Signature</h1>
  </header>

  <div class="padwrap">
    <div class="pad">
      <canvas bind:this={canvas} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}></canvas>
      <span class="x">×</span>
      <span class="baseline"></span>
      {#if empty}<span class="ph" transition:fade={{ duration: 200 }}>Signez avec le doigt</span>{/if}
    </div>
    <div class="tools">
      <div class="inks">
        {#each ['#141414', '#1d3a8a'] as c (c)}
          <button class="inkdot" class:on={ink === c} style:background={c} onclick={() => { ink = c; haptic() }} aria-label="Encre"></button>
        {/each}
      </div>
      <button class="link" onclick={clear} disabled={empty}>Effacer</button>
    </div>
    <button class="key key-ink full" onclick={save} disabled={empty}>Enregistrer</button>
  </div>

  {#if app.signatures.length}
    <div class="saved">
      <h2 class="display">Enregistrées <sup class="num">{app.signatures.length}</sup></h2>
      <div class="list">
        {#each app.signatures as s (s.id)}
          <div class="item" transition:fade>
            <BlobImg key={s.key} fit="contain" />
            <button class="del" onclick={() => { if (confirm('Supprimer cette signature ?')) removeSignature(s) }} aria-label="Supprimer"><Icon name="trash" size={16} /></button>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .sigs {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--field);
    color: var(--field-ink);
    overflow-y: auto;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: calc(var(--sat) + 4px) 10px 0;
  }
  .ttl {
    font-size: 32px;
    line-height: 1;
    margin: 0;
  }
  .padwrap {
    padding: 14px 14px 0;
  }
  .pad {
    position: relative;
    height: 260px;
    border-radius: 4px;
    background: #fff;
    box-shadow: var(--sheet-shadow);
    overflow: hidden;

  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
  .x {
    position: absolute;
    left: 24px;
    bottom: 64px;
    font-family: var(--display);
    font-size: 26px;
    line-height: 1;
    color: #111;
    pointer-events: none;
  }
  .baseline {
    position: absolute;
    left: 24px;
    right: 24px;
    bottom: 62px;
    height: 1px;
    background: #111;
    pointer-events: none;
  }
  .ph {
    position: absolute;
    left: 24px;
    bottom: 34px;
    font-size: 12.5px;
    color: #8f8a80;
    pointer-events: none;
  }
  .tools {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 16px 4px 12px;
  }
  .inks {
    display: flex;
    gap: 14px;
  }
  .inkdot {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22), 0 0 0 2px var(--field), 0 0 0 3px transparent;
    transition: box-shadow 0.2s, transform 0.2s var(--ease-out);
  }
  .inkdot.on {
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22), 0 0 0 2.5px var(--field), 0 0 0 4.5px var(--field-ink);
    transform: none;
  }
  .link {
    height: 36px;
    padding: 0 14px;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
    color: var(--field-ink);
    box-shadow: inset 0 0 0 1px var(--rule-2);
  }
  .link:disabled {
    opacity: 0.3;
  }
  .full {
    width: 100%;
  }
  .saved {
    padding: 34px 14px calc(var(--sab) + 20px);
  }
  h2 {
    font-size: 26px;
    margin: 0;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--field-ink);
  }
  h2 sup {
    font-family: var(--font);
    font-size: 12px;
    letter-spacing: 0;
    color: var(--field-ink-2);
    vertical-align: top;
    margin-left: 4px;
  }
  .list {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-top: 14px;
  }
  .item {
    position: relative;
    height: 84px;
    border-radius: 3px;
    background: #fff;
    box-shadow: var(--sheet-shadow);
    padding: 12px 16px;
  }
  .del {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: #9d9d99;
  }
</style>
