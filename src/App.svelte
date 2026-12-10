<script lang="ts">
  import { onMount } from 'svelte'
  import { app, nav, loadAll, initHistory, pop } from './lib/state.svelte'
  import { vision } from './lib/vision/vision'
  import Library from './views/Library.svelte'
  import Camera from './views/Camera.svelte'
  import DocView from './views/DocView.svelte'
  import Crop from './views/Crop.svelte'
  import Annotate from './views/Annotate.svelte'
  import Settings from './views/Settings.svelte'
  import Signatures from './views/Signatures.svelte'
  import LockScreen from './views/LockScreen.svelte'
  import Toasts from './components/Toasts.svelte'

  let locked = $state(false)
  let hiddenAt = 0
  let dark = $state(matchMedia('(prefers-color-scheme: dark)').matches)

  onMount(() => {
    initHistory()
    loadAll().then(() => {
      if (app.settings.lock && app.settings.lockCredentialId) locked = true
    })
    // OpenCV is heavy: start loading it as soon as the UI is idle.
    const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 300))
    idle(() => vision.warmup())
    navigator.storage?.persist?.().catch(() => {})

    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onMq = () => (dark = mq.matches)
    mq.addEventListener('change', onMq)
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else if (app.settings.lock && app.settings.lockCredentialId && hiddenAt && Date.now() - hiddenAt > app.settings.lockDelay) locked = true
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      mq.removeEventListener('change', onMq)
      document.removeEventListener('visibilitychange', onVis)
    }
  })

  const theme = $derived(app.settings.theme === 'system' ? (dark ? 'dark' : 'light') : app.settings.theme)
  $effect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0d0d0c' : '#f5f2ec')
  })

  // ---- screen transitions -------------------------------------------------------
  const modal = (name: string) => name === 'camera'

  function enter(node: HTMLElement, { name }: { name: string }) {
    if (nav.dir <= 0) return { duration: 0 }
    if (modal(name))
      return {
        duration: 460,
        css: (t: number) => {
          const e = 1 - Math.pow(1 - t, 4)
          return `transform: translate3d(0, ${(1 - e) * 100}%, 0)`
        },
      }
    return {
      duration: 480,
      css: (t: number) => {
        const e = 1 - Math.pow(1 - t, 4)
        return `transform: translate3d(${(1 - e) * 100}%, 0, 0); box-shadow: -20px 0 50px rgba(0,0,0,${0.12 * e})`
      },
    }
  }
  function leave(node: HTMLElement, { name }: { name: string }) {
    const from = swipeX / (node.offsetWidth || 1)
    if (modal(name))
      return {
        duration: 380,
        css: (t: number) => {
          const e = Math.pow(t, 2)
          return `transform: translate3d(0, ${(1 - e) * 100}%, 0)`
        },
      }
    return {
      duration: from > 0 ? 260 : 400,
      css: (t: number) => {
        const u = 1 - t
        const e = 1 - Math.pow(1 - u, 3)
        return `transform: translate3d(${(from + (1 - from) * e) * 100}%, 0, 0)`
      },
    }
  }

  // ---- edge swipe back (iOS standalone has no native back gesture) ---------------
  let swipeX = $state(0)
  let swiping = $state(false)
  let sx = 0, sy = 0, decided = false
  function edgeDown(e: PointerEvent) {
    if (nav.stack.length < 2 || modal(nav.stack[nav.stack.length - 1].name)) return
    if (e.clientX > 22) return
    swiping = true
    decided = false
    sx = e.clientX
    sy = e.clientY
  }
  function edgeMove(e: PointerEvent) {
    if (!swiping) return
    const dx = e.clientX - sx, dy = e.clientY - sy
    if (!decided) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      decided = true
      if (Math.abs(dy) > Math.abs(dx)) { swiping = false; return }
    }
    swipeX = Math.max(0, dx)
  }
  function edgeUp() {
    if (!swiping) return
    swiping = false
    if (swipeX > window.innerWidth * 0.33) {
      pop()
      setTimeout(() => (swipeX = 0), 300)
    } else swipeX = 0
  }
</script>

<div
  class="stack"
  onpointerdowncapture={edgeDown}
  onpointermove={edgeMove}
  onpointerup={edgeUp}
  onpointercancel={edgeUp}
  role="presentation"
>
  {#each nav.stack as s, i (s)}
    {@const isTop = i === nav.stack.length - 1}
    {@const behind = i === nav.stack.length - 2}
    {@const topModal = modal(nav.stack[nav.stack.length - 1].name)}
    <section
      class="layer"
      class:behind={!isTop && !topModal}
      class:modal={modal(s.name)}
      class:hidden={i < nav.stack.length - 2}
      style:transform={isTop && swipeX ? `translate3d(${swipeX}px,0,0)` : behind && swipeX ? `translate3d(${-30 + (30 * swipeX) / window.innerWidth}%,0,0)` : undefined}
      style:transition={swipeX && !swiping ? 'transform .3s var(--ease)' : swiping ? 'none' : undefined}
      in:enter={{ name: s.name }}
      out:leave={{ name: s.name }}
      inert={!isTop}
    >
      {#if s.name === 'library'}<Library />
      {:else if s.name === 'camera'}<Camera screen={s} />
      {:else if s.name === 'doc'}<DocView screen={s} />
      {:else if s.name === 'crop'}<Crop screen={s} />
      {:else if s.name === 'annotate'}<Annotate screen={s} />
      {:else if s.name === 'settings'}<Settings />
      {:else if s.name === 'signatures'}<Signatures />
      {/if}
    </section>
  {/each}
</div>

<Toasts />

{#if locked}
  <LockScreen onunlock={() => (locked = false)} />
{/if}

<style>
  .stack {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--bg);
  }
  .layer {
    position: absolute;
    inset: 0;
    background: var(--bg);
    will-change: transform;
    transition: transform 0.48s var(--ease), filter 0.48s var(--ease);
    contain: strict;
  }
  .layer.behind:not(.modal) {
    transform: translate3d(-30%, 0, 0);
    filter: brightness(0.94);
  }
  :global([data-theme='dark']) .layer.behind:not(.modal) {
    filter: brightness(0.7);
  }
  .layer.hidden {
    visibility: hidden;
  }
</style>
