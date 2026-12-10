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
    justCaptured = shots.length + 1
    clearTimeout(capturedTimer)
    capturedTimer = setTimeout(() => (justCaptured = 0), 1400)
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

  let justCaptured = $state(0)
  let capturedTimer: ReturnType<typeof setTimeout> | undefined

  /** One line of guidance, always telling the person what to do next. */
  const status = $derived.by(() => {
    if (error || starting) return ''
    if (justCaptured) return mode === 'id' ? (justCaptured === 1 ? 'Recto enregistré' : 'Verso enregistré') : `Page ${justCaptured} enregistrée`
    if (!cvReady) return 'Préparation de la détection'
    if (mode === 'id' && !shown) return idStep === 'Recto' ? 'Placez le recto dans le cadre' : 'Retournez la carte'
    if (!shown) return 'Cadrez toute la page'
    if (lockProgress > 0.05) return 'Ne bougez plus'
    if (!auto) return 'Touchez le déclencheur'
    return 'Tenez le téléphone immobile'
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
            <rect x={guide.x} y={guide.y} width={guide.w} height={guide.h} rx="16" fill="black" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.5)" mask="url(#hole)" />
        <rect class="guide" x={guide.x} y={guide.y} width={guide.w} height={guide.h} rx="16" />
        <!-- portrait + chip hints, so the frame reads as a card -->
        <rect class="hint" x={guide.x + guide.w * 0.07} y={guide.y + guide.h * 0.24} width={guide.w * 0.24} height={guide.h * 0.56} rx="6" />
        <rect class="hint" x={guide.x + guide.w * 0.38} y={guide.y + guide.h * 0.3} width={guide.w * 0.44} height="3" rx="1.5" />
        <rect class="hint" x={guide.x + guide.w * 0.38} y={guide.y + guide.h * 0.42} width={guide.w * 0.34} height="3" rx="1.5" />
        <rect class="hint" x={guide.x + guide.w * 0.38} y={guide.y + guide.h * 0.54} width={guide.w * 0.4} height="3" rx="1.5" />
      {/if}
      {#if poly}
        <polygon class="quad" points={poly} style:fill-opacity={0.1 + lockProgress * 0.35} />
        {#each shown ?? [] as p, i (i)}
          {@const sp = toStage(p)}
          <rect class="corner" x={sp.x - 6} y={sp.y - 6} width="12" height="12" rx="2" />
        {/each}
      {/if}
    </svg>

    {#if flash}<div class="flash" out:fade={{ duration: 300 }}></div>{/if}

    {#if starting}
      <div class="center" out:fade><div class="spinner" style="color:#f5da6b"></div></div>
    {:else if error}
      <div class="center err" in:fade>
        <p>{error}</p>
        <button class="key key-butter" onclick={() => galleryInput.click()}>Importer une photo</button>
      </div>
    {/if}

    {#if status}
      {#key status}
        <div class="status" class:hot={lockProgress > 0.05 || justCaptured} in:fly={{ y: 8, duration: 280 }}>{status}</div>
      {/key}
    {/if}
  </div>

  <div class="top">
    <button class="cbtn" onclick={cancel} aria-label="Fermer"><Icon name="close" size={20} stroke={2} /></button>
    <div class="modes" style:--i={mode === 'doc' ? 0 : 1}>
      <span class="knob"></span>
      <button class:active={mode === 'doc'} onclick={() => switchMode('doc')}>Document</button>
      <button class:active={mode === 'id'} onclick={() => switchMode('id')}>Identité</button>
    </div>
    <div class="right">
      {#if torchSupported}
        <button class="cbtn" class:on={torch} onclick={toggleTorch} aria-label="Lampe"><Icon name={torch ? 'flash' : 'flash-off'} size={19} stroke={2} /></button>
      {/if}
      <button class="cbtn auto" class:on={auto} onclick={toggleAuto} aria-label="Capture automatique">A</button>
    </div>
  </div>

  <div class="bottom">
    <div class="slot">
      {#if shots.length}
        <button class="thumbs" onclick={finish} aria-label="Terminer" in:scale={{ start: 0.6, duration: 320 }}>
          {#each shots.slice(-3) as s, i (s.id)}
            <span class="th" style:transform="rotate({(i - Math.min(2, shots.length - 1)) * 5}deg)" in:fly={{ y: -220, x: 40, duration: 560, opacity: 0.3 }}>
              {#if s.thumbUrl}<img src={s.thumbUrl} alt="" />{:else}<span class="skeleton"></span>{/if}
            </span>
          {/each}
        </button>
      {:else}
        <button class="cbtn big" onclick={() => galleryInput.click()} aria-label="Galerie"><Icon name="image" size={22} stroke={1.9} /></button>
      {/if}
    </div>
    <button class="shutter" onclick={() => capture(false)} disabled={!!error || starting} aria-label="Capturer">
      <svg viewBox="0 0 92 92" class="progress"><circle cx="46" cy="46" r="44" style:stroke-dashoffset={276.5 * (1 - lockProgress)} /></svg>
      <span class="core"></span>
    </button>
    <div class="slot">
      {#if shots.length && mode === 'doc'}
        <button class="done" onclick={finish} in:scale={{ start: 0.7, duration: 300 }} disabled={finishing}>
          {#if finishing || processing}<span class="spinner"></span>{:else}<span class="display num">{shots.length}</span><Icon name="arrow" size={18} stroke={2.2} />{/if}
        </button>
      {/if}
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
    border-radius: 0 0 32px 32px;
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
    fill: #f5da6b;
    stroke: #f5da6b;
    stroke-width: 2.5;
    stroke-linejoin: round;
  }
  .corner {
    fill: #f5da6b;
    stroke: #121110;
    stroke-width: 1.5;
  }
  .guide {
    fill: none;
    stroke: #f5da6b;
    stroke-width: 2.5;
  }
  .hint {
    fill: rgba(245, 218, 107, 0.22);
  }
  .flash {
    position: absolute;
    inset: 0;
    background: #f5da6b;
    opacity: 0.55;
    mix-blend-mode: screen;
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
    font-size: 16px;
    line-height: 1.5;
    color: rgba(255, 255, 255, 0.85);
    margin: 0;
  }
  .status {
    position: absolute;
    left: 50%;
    bottom: 22px;
    translate: -50% 0;
    padding: 11px 18px;
    border-radius: 14px;
    background: rgba(18, 17, 16, 0.72);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    font-size: 15px;
    font-weight: 600;
    white-space: nowrap;
    transition: background-color 0.25s, color 0.25s;
  }
  .status.hot {
    background: #f5da6b;
    color: #121110;
  }
  .top {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    padding: calc(var(--sat) + 8px) 14px 10px;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    z-index: 2;
  }
  .right {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .cbtn {
    width: 42px;
    height: 42px;
    border-radius: 14px;
    display: grid;
    place-items: center;
    color: #fff;
    background: rgba(18, 17, 16, 0.55);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    transition: transform 0.3s var(--ease-out), background-color 0.2s, color 0.2s;
  }
  .cbtn:active {
    transform: scale(0.9);
  }
  .cbtn.on {
    background: #f5da6b;
    color: #121110;
  }
  .cbtn.auto {
    font-weight: 800;
    font-stretch: 75%;
    font-size: 19px;
  }
  .cbtn.big {
    width: 56px;
    height: 56px;
    border-radius: 18px;
    background: #23221f;
  }
  .modes {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    padding: 4px;
    border-radius: 15px;
    background: rgba(18, 17, 16, 0.55);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
  }
  .knob {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 4px;
    width: calc(50% - 4px);
    border-radius: 11px;
    background: #f5da6b;
    transform: translateX(calc(100% * var(--i)));
    transition: transform 0.42s var(--ease);
  }
  .modes button {
    position: relative;
    height: 34px;
    padding: 0 14px;
    font-size: 14px;
    font-weight: 620;
    font-stretch: 88%;
    color: rgba(255, 255, 255, 0.75);
    transition: color 0.3s;
  }
  .modes button.active {
    color: #121110;
  }
  .bottom {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    padding: 18px 26px calc(var(--sab) + 20px);
  }
  .slot {
    display: grid;
    place-items: center;
    min-height: 70px;
  }
  .shutter {
    position: relative;
    width: 92px;
    height: 92px;
    display: grid;
    place-items: center;
  }
  .shutter::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    box-shadow: inset 0 0 0 3px #3a3933;
  }
  .progress {
    position: absolute;
    inset: 0;
    transform: rotate(-90deg);
  }
  .progress circle {
    fill: none;
    stroke: #f5da6b;
    stroke-width: 4;
    stroke-dasharray: 276.5;
    transition: stroke-dashoffset 0.12s linear;
  }
  .core {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: #f5da6b;
    transition: transform 0.25s var(--ease-out), border-radius 0.3s var(--ease);
  }
  .shutter:active .core {
    transform: scale(0.86);
    border-radius: 30%;
  }
  .shutter:disabled {
    opacity: 0.35;
  }
  .thumbs {
    position: relative;
    width: 54px;
    height: 70px;
  }
  .th {
    position: absolute;
    inset: 0;
    border-radius: 2px;
    overflow: hidden;
    background: #fff;
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.6);
  }
  .th img,
  .th .skeleton {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
    display: block;
  }
  .done {
    height: 56px;
    min-width: 76px;
    padding: 0 16px;
    border-radius: 18px;
    background: #f4f1e8;
    color: #121110;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  .done .display {
    font-size: 30px;
    line-height: 0.8;
  }
</style>
