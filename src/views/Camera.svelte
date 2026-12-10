<script lang="ts">
  import { onMount } from 'svelte'
  import { fade, fly, scale } from 'svelte/transition'
  import Icon from '../components/Icon.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import { app, pop, replace, addPages, toast, saveSettings, type Captured } from '../lib/state.svelte'
  import { vision } from '../lib/vision/vision'
  import { uid } from '../lib/db'
  import { haptic } from '../lib/haptics'
  import { importImages } from '../lib/importer'
  import { ID_ASPECT, type Quad } from '../lib/types'

  let { screen }: { screen: { mode: 'doc' | 'id'; appendTo?: string } } = $props()

  // svelte-ignore state_referenced_locally
  let mode = $state<'doc' | 'id'>(screen.mode)
  let video: HTMLVideoElement
  let stage: HTMLDivElement
  let stream: MediaStream | null = null
  let error = $state<string | null>(null)
  let starting = $state(true)
  let cvReady = $state(false)
  let torch = $state(false)
  let torchSupported = $state(false)
  let flash = $state(false)
  let shots = $state<{ cap: Captured | null; thumbUrl: string | null; id: string }[]>([])
  let processing = $state(0)
  let lockProgress = $state(0)
  let stageW = $state(0)
  let stageH = $state(0)
  let vw = $state(0)
  let vh = $state(0)
  let alive = true

  const idStep = $derived(mode === 'id' ? (shots.length % 2 === 0 ? 'Recto' : 'Verso') : '')
  const auto = $derived(app.settings.autoCapture)

  // ---- camera -----------------------------------------------------------------------
  async function start() {
    starting = true
    error = null
    try {
      const constraints: MediaStreamConstraints = {
        audio: false,
        video: app.settings.cameraId
          ? { deviceId: { exact: app.settings.cameraId }, width: { ideal: 3840 }, height: { ideal: 2160 } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints)
      } catch (e) {
        if (app.settings.cameraId) {
          app.settings.cameraId = null
          void saveSettings()
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } })
        } else throw e
      }
      if (!alive) { stop(); return }
      video.srcObject = stream
      await video.play()
      vw = video.videoWidth
      vh = video.videoHeight
      const track = stream.getVideoTracks()[0]
      const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] }
      torchSupported = !!caps.torch
      if (caps.focusMode?.includes('continuous')) {
        track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
      }
      starting = false
      loop()
    } catch (e) {
      starting = false
      const name = (e as DOMException)?.name
      error =
        name === 'NotAllowedError'
          ? 'L’accès à la caméra a été refusé. Autorisez-le dans les réglages du navigateur, ou importez une photo.'
          : 'Caméra indisponible. Vous pouvez importer une photo à la place.'
    }
  }

  function stop() {
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
  }

  async function toggleTorch() {
    const track = stream?.getVideoTracks()[0]
    if (!track) return
    torch = !torch
    haptic()
    try {
      await track.applyConstraints({ advanced: [{ torch } as MediaTrackConstraintSet] })
    } catch {
      torch = false
    }
  }

  // ---- live detection ---------------------------------------------------------------
  const det = document.createElement('canvas')
  const dctx = det.getContext('2d', { willReadFrequently: true })!
  let target: Quad | null = null
  let shown = $state<Quad | null>(null)
  let history: { q: Quad; t: number }[] = []
  let armed = true
  let detecting = false
  let lastDetect = 0

  async function detectFrame() {
    if (detecting || !video.videoWidth || processing > 0) return
    detecting = true
    try {
      const s = 480 / Math.max(video.videoWidth, video.videoHeight)
      det.width = Math.round(video.videoWidth * s)
      det.height = Math.round(video.videoHeight * s)
      dctx.drawImage(video, 0, 0, det.width, det.height)
      const img = dctx.getImageData(0, 0, det.width, det.height)
      const q = await vision.detect(img, mode)
      cvReady = true
      onDetection(q)
    } catch {
      /* keep going */
    } finally {
      detecting = false
      lastDetect = performance.now()
    }
  }

  function moved(a: Quad, b: Quad) {
    return Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)))
  }

  function area(q: Quad) {
    let a = 0
    for (let i = 0; i < 4; i++) { const p = q[i], n = q[(i + 1) % 4]; a += p.x * n.y - n.x * p.y }
    return Math.abs(a) / 2
  }

  function onDetection(q: Quad | null) {
    const now = performance.now()
    target = q
    if (!q) {
      history = []
      armed = true
      lockProgress = 0
      return
    }
    history.push({ q, t: now })
    history = history.filter((h) => now - h.t < 1400)
    // re-arm once the page moved away from the last captured position
    if (!armed && lastCaptured && moved(q, lastCaptured) > 0.12) armed = true
    if (!auto || !armed) { lockProgress = 0; return }
    const recent = history.filter((h) => now - h.t < 1000)
    const stable = recent.length >= 4 && recent.every((h) => moved(h.q, q) < 0.018)
    const big = area(q) > (mode === 'id' ? 0.05 : 0.15)
    if (stable && big) {
      const span = now - recent[0].t
      lockProgress = Math.min(1, span / 900)
      if (lockProgress >= 1) { armed = false; void capture(true) }
    } else lockProgress = Math.max(0, lockProgress - 0.35)
  }

  let lastCaptured: Quad | null = null
  let raf = 0
  function loop() {
    if (!alive) return
    raf = requestAnimationFrame(loop)
    if (performance.now() - lastDetect > 70) void detectFrame()
    // ease the drawn quad toward the latest detection for a fluid overlay
    if (target) {
      if (!shown) shown = target.map((p) => ({ ...p })) as Quad
      else {
        const k = 0.35
        shown = shown.map((p, i) => ({ x: p.x + (target![i].x - p.x) * k, y: p.y + (target![i].y - p.y) * k })) as Quad
      }
    } else if (shown) shown = null
  }

  // map normalized video coords to the cover-fitted stage
  const fitCover = $derived.by(() => {
    if (!vw || !vh || !stageW || !stageH) return { s: 1, ox: 0, oy: 0 }
    const s = Math.max(stageW / vw, stageH / vh)
    return { s, ox: (stageW - vw * s) / 2, oy: (stageH - vh * s) / 2 }
  })
  const toStage = (p: { x: number; y: number }) => ({ x: fitCover.ox + p.x * vw * fitCover.s, y: fitCover.oy + p.y * vh * fitCover.s })
  const poly = $derived(shown ? shown.map(toStage).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') : '')

  // ID guide frame (stage px) and its normalized video rect
  const guide = $derived.by(() => {
    const w = Math.min(stageW * 0.84, 520)
    const h = w / ID_ASPECT
    return { x: (stageW - w) / 2, y: stageH * 0.42 - h / 2, w, h }
  })
  function guideNorm() {
    const { s, ox, oy } = fitCover
    return { x: (guide.x - ox) / s / vw, y: (guide.y - oy) / s / vh, w: guide.w / s / vw, h: guide.h / s / vh }
  }

  // ---- capture --------------------------------------------------------------------------
  async function grab(): Promise<ImageBitmap> {
    try {
      return await createImageBitmap(video)
    } catch {
      const c = document.createElement('canvas')
      c.width = video.videoWidth
      c.height = video.videoHeight
      c.getContext('2d')!.drawImage(video, 0, 0)
      return createImageBitmap(c)
    }
  }

  async function capture(isAuto = false) {
    if (!video?.videoWidth) return
    haptic(isAuto ? 'success' : 'medium')
    flash = true
    setTimeout(() => (flash = false), 160)
    const hint = target ? (target.map((p) => ({ ...p })) as Quad) : null
    lastCaptured = hint
    armed = false
    lockProgress = 0
    const id = uid()
    const filter = mode === 'id' ? app.settings.idFilter : app.settings.defaultFilter
    shots = [...shots, { cap: null, thumbUrl: null, id }]
    processing++
    try {
      const bitmap = await grab()
      const r = await vision.ingest({
        bitmap,
        key: id,
        mode,
        hint,
        guide: mode === 'id' ? guideNorm() : null,
        filter,
        detect: true,
        forceAspect: mode === 'id' ? ID_ASPECT : undefined,
      })
      const cap: Captured = { ...r, filter, forceAspect: mode === 'id' ? ID_ASPECT : undefined }
      shots = shots.map((s) => (s.id === id ? { ...s, cap, thumbUrl: URL.createObjectURL(r.thumb) } : s))
    } catch (e) {
      console.error(e)
      shots = shots.filter((s) => s.id !== id)
      toast('La capture a échoué')
    } finally {
      processing--
      if (!target) armed = true
    }
    // ID card: recto + verso captured -> open the document
    if (mode === 'id' && shots.length >= 2 && shots.every((s) => s.cap)) void finish()
  }

  // ---- gallery ------------------------------------------------------------------------
  let galleryInput: HTMLInputElement
  async function onGallery(e: Event) {
    const files = [...((e.target as HTMLInputElement).files ?? [])]
    ;(e.target as HTMLInputElement).value = ''
    if (!files.length) return
    processing++
    try {
      const caps = await importImages(files)
      shots = [...shots, ...caps.map((cap) => ({ cap, thumbUrl: URL.createObjectURL(cap.thumb), id: uid() }))]
    } catch {
      toast('Import impossible')
    } finally {
      processing--
    }
  }

  // ---- finish / cancel -------------------------------------------------------------------
  let finishing = $state(false)
  async function finish() {
    if (finishing) return
    finishing = true
    while (processing > 0) await new Promise((r) => setTimeout(r, 60))
    const caps = shots.map((s) => s.cap).filter(Boolean) as Captured[]
    if (!caps.length) { finishing = false; return }
    stop()
    const doc = await addPages(caps, { appendTo: screen.appendTo, kind: mode === 'id' ? 'idcard' : 'document' })
    haptic('success')
    replace({ name: 'doc', id: doc.id, page: screen.appendTo ? doc.pageIds.length - caps.length : 0 })
  }

  function cancel() {
    if (shots.length && !confirm(`Abandonner ${shots.length > 1 ? `les ${shots.length} pages` : 'la page'} numérisée${shots.length > 1 ? 's' : ''} ?`)) return
    pop()
  }

  function switchMode(m: 'doc' | 'id') {
    if (m === mode) return
    if (shots.length) { toast('Terminez d’abord la numérisation en cours'); return }
    haptic()
    mode = m
    target = null
    history = []
  }

  function toggleAuto() {
    app.settings.autoCapture = !app.settings.autoCapture
    void saveSettings()
    haptic()
    toast(app.settings.autoCapture ? 'Capture automatique activée' : 'Capture manuelle')
  }

  onMount(() => {
    void start()
    vision.warmup().then(() => (cvReady = true))
    const ro = new ResizeObserver(() => { stageW = stage.clientWidth; stageH = stage.clientHeight })
    ro.observe(stage)
    const onVis = () => {
      if (document.visibilityState === 'hidden') stop()
      else if (alive && !stream && !finishing) void start()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      stop()
      shots.forEach((s) => s.thumbUrl && URL.revokeObjectURL(s.thumbUrl))
    }
  })
</script>

<div class="cam">
  <div class="stage" bind:this={stage}>
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={video} playsinline muted autoplay></video>

    <svg class="overlay" width={stageW} height={stageH} aria-hidden="true">
      {#if mode === 'id'}
        <defs>
          <mask id="hole">
            <rect width="100%" height="100%" fill="white" />
            <rect x={guide.x} y={guide.y} width={guide.w} height={guide.h} rx="14" fill="black" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.45)" mask="url(#hole)" />
        <rect class="guide" x={guide.x} y={guide.y} width={guide.w} height={guide.h} rx="14" />
      {/if}
      {#if poly}
        <polygon class="quad" class:locking={lockProgress > 0} points={poly} />
        {#each shown ?? [] as p, i (i)}
          {@const sp = toStage(p)}
          <circle class="corner" cx={sp.x} cy={sp.y} r="5" />
        {/each}
      {/if}
    </svg>

    {#if flash}<div class="flash" out:fade={{ duration: 260 }}></div>{/if}

    {#if starting}
      <div class="center" out:fade><div class="spinner" style="color:#fff"></div></div>
    {:else if error}
      <div class="center err" in:fade>
        <p>{error}</p>
        <button class="btn btn-ghost light" onclick={() => galleryInput.click()}>Importer une photo</button>
      </div>
    {/if}

    {#if mode === 'id' && !error}
      {#key idStep}
        <div class="step" style:top="{guide.y + guide.h + 22}px" in:fly={{ y: 8, duration: 360 }}>
          <span class="serif">{idStep}</span>
          <small>{idStep === 'Recto' ? 'Placez la carte dans le cadre' : 'Retournez la carte'}</small>
        </div>
      {/key}
    {/if}
  </div>

  <div class="top">
    <button class="cbtn" onclick={cancel} aria-label="Fermer"><Icon name="close" size={22} /></button>
    <div class="mid">
      {#if !cvReady && !error}<span class="hint" transition:fade>Préparation de la détection…</span>{/if}
    </div>
    <div class="right">
      {#if torchSupported}
        <button class="cbtn" class:on={torch} onclick={toggleTorch} aria-label="Lampe"><Icon name={torch ? 'flash' : 'flash-off'} size={20} /></button>
      {/if}
      <button class="pill" class:on={auto} onclick={toggleAuto}>AUTO</button>
    </div>
  </div>

  <div class="bottom">
    <div class="modes">
      <button class:active={mode === 'doc'} onclick={() => switchMode('doc')}>Document</button>
      <button class:active={mode === 'id'} onclick={() => switchMode('id')}>Identité</button>
    </div>
    <div class="controls">
      <div class="slot">
        {#if shots.length}
          <button class="thumbs" onclick={finish} aria-label="Terminer" in:scale={{ start: 0.6, duration: 320 }}>
            {#each shots.slice(-3) as s, i (s.id)}
              <span class="th" style:transform="rotate({(i - Math.min(2, shots.length - 1)) * 4}deg)" in:fly={{ y: -160, x: 60, duration: 520, opacity: 0.2 }}>
                {#if s.thumbUrl}<img src={s.thumbUrl} alt="" />{:else}<span class="skeleton"></span>{/if}
              </span>
            {/each}
            <span class="badge">{shots.length}</span>
          </button>
        {:else}
          <button class="cbtn" onclick={() => galleryInput.click()} aria-label="Galerie"><Icon name="image" size={24} /></button>
        {/if}
      </div>
      <button class="shutter" onclick={() => capture(false)} disabled={!!error || starting} aria-label="Capturer">
        <svg viewBox="0 0 84 84" class="progress"><circle cx="42" cy="42" r="40" style:stroke-dashoffset={251.3 * (1 - lockProgress)} /></svg>
        <span class="core"></span>
      </button>
      <div class="slot">
        {#if shots.length && mode === 'doc'}
          <button class="done" onclick={finish} in:fade disabled={finishing}>
            {#if finishing || processing}<span class="spinner"></span>{:else}OK{/if}
          </button>
        {/if}
      </div>
    </div>
  </div>
</div>

<input bind:this={galleryInput} type="file" accept="image/*" multiple hidden onchange={onGallery} />

<style>
  .cam {
    position: absolute;
    inset: 0;
    background: #000;
    color: #fff;
    display: flex;
    flex-direction: column;
  }
  .stage {
    position: relative;
    flex: 1;
    overflow: hidden;
  }
  video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .quad {
    fill: rgba(201, 172, 120, 0.14);
    stroke: #d9bd88;
    stroke-width: 1.5;
    stroke-linejoin: round;
    transition: fill 0.3s;
  }
  .quad.locking {
    fill: rgba(201, 172, 120, 0.26);
  }
  .corner {
    fill: #fff;
    stroke: #d9bd88;
    stroke-width: 1.5;
  }
  .guide {
    fill: none;
    stroke: rgba(255, 255, 255, 0.85);
    stroke-width: 1.2;
    stroke-dasharray: 2 6;
  }
  .flash {
    position: absolute;
    inset: 0;
    background: #fff;
    opacity: 0.85;
  }
  .center {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    align-content: center;
    gap: 22px;
    padding: 0 40px;
    text-align: center;
  }
  .center p {
    font-size: 15px;
    line-height: 1.5;
    color: rgba(255, 255, 255, 0.8);
    margin: 0;
  }
  .btn.light {
    color: #fff;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
  }
  .step {
    position: absolute;
    left: 0;
    right: 0;
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .step span {
    font-size: 30px;
  }
  .step small {
    font-size: 13px;
    color: rgba(255, 255, 255, 0.7);
  }
  .top {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    padding: calc(var(--sat) + 6px) 14px 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: linear-gradient(to bottom, rgba(0, 0, 0, 0.45), transparent);
  }
  .mid {
    flex: 1;
    text-align: center;
  }
  .hint {
    font-size: 12.5px;
    color: rgba(255, 255, 255, 0.75);
  }
  .right {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .cbtn {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: #fff;
    background: rgba(255, 255, 255, 0.1);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    transition: transform 0.3s var(--ease-out), background 0.2s;
  }
  .cbtn:active {
    transform: scale(0.9);
  }
  .cbtn.on {
    background: #fff;
    color: #000;
  }
  .pill {
    height: 30px;
    padding: 0 12px;
    border-radius: 999px;
    font-size: 11.5px;
    letter-spacing: 0.14em;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.7);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.3);
    transition: all 0.25s;
  }
  .pill.on {
    color: #000;
    background: #d9bd88;
    box-shadow: none;
  }
  .bottom {
    padding: 14px 0 calc(var(--sab) + 18px);
    background: #000;
  }
  .modes {
    display: flex;
    justify-content: center;
    gap: 26px;
    margin-bottom: 16px;
  }
  .modes button {
    font-size: 12px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.5);
    padding: 6px 2px;
    transition: color 0.25s;
  }
  .modes button.active {
    color: #d9bd88;
  }
  .controls {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    padding: 0 30px;
  }
  .slot {
    display: grid;
    place-items: center;
    min-height: 60px;
  }
  .shutter {
    position: relative;
    width: 84px;
    height: 84px;
    display: grid;
    place-items: center;
  }
  .shutter::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 3px solid rgba(255, 255, 255, 0.9);
  }
  .progress {
    position: absolute;
    inset: 0;
    transform: rotate(-90deg);
  }
  .progress circle {
    fill: none;
    stroke: #d9bd88;
    stroke-width: 3.5;
    stroke-dasharray: 251.3;
    transition: stroke-dashoffset 0.12s linear;
  }
  .core {
    width: 66px;
    height: 66px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.25s var(--ease-out);
  }
  .shutter:active .core {
    transform: scale(0.88);
  }
  .shutter:disabled {
    opacity: 0.4;
  }
  .thumbs {
    position: relative;
    width: 52px;
    height: 64px;
  }
  .th {
    position: absolute;
    inset: 0;
    border-radius: 6px;
    overflow: hidden;
    background: #222;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
    border: 1.5px solid #fff;
  }
  .th img,
  .th .skeleton {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .badge {
    position: absolute;
    top: -8px;
    right: -10px;
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    border-radius: 11px;
    background: #d9bd88;
    color: #000;
    font-size: 12px;
    font-weight: 600;
    display: grid;
    place-items: center;
  }
  .done {
    height: 44px;
    min-width: 64px;
    padding: 0 18px;
    border-radius: 999px;
    background: #fff;
    color: #000;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.06em;
    display: grid;
    place-items: center;
  }
</style>
