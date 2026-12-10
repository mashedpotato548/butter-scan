<script lang="ts">
  import type { Snippet } from 'svelte'
  import { fade } from 'svelte/transition'

  let {
    open = $bindable(false),
    title = '',
    children,
    onclose,
    tall = false,
  }: { open?: boolean; title?: string; children: Snippet; onclose?: () => void; tall?: boolean } = $props()

  let dragY = $state(0)
  let dragging = $state(false)
  let startY = 0
  let panel: HTMLDivElement | undefined = $state()

  function close() {
    open = false
    onclose?.()
  }

  function slide(node: HTMLElement, { duration = 420 } = {}) {
    return {
      duration,
      css: (t: number) => {
        const e = 1 - Math.pow(1 - t, 4)
        return `transform: translate3d(0, ${(1 - e) * 100}%, 0)`
      },
    }
  }

  function down(e: PointerEvent) {
    dragging = true
    startY = e.clientY
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!dragging) return
    dragY = Math.max(0, e.clientY - startY)
  }
  function up() {
    if (!dragging) return
    dragging = false
    const h = panel?.offsetHeight ?? 400
    if (dragY > Math.min(140, h * 0.3)) close()
    dragY = 0
  }
</script>

{#if open}
  <div class="scrim" transition:fade={{ duration: 280 }} onclick={close} role="presentation"></div>
  <div
    class="sheet"
    class:tall
    bind:this={panel}
    transition:slide
    style:transform={dragY ? `translate3d(0, ${dragY}px, 0)` : undefined}
    style:transition={dragging ? 'none' : 'transform 0.4s var(--ease)'}
    role="dialog"
    aria-modal="true"
    aria-label={title}
  >
    <div class="grip" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="presentation">
      <span></span>
      {#if title}<h2 class="serif">{title}</h2>{/if}
    </div>
    <div class="content scroll">
      {@render children()}
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
    z-index: 80;
    backdrop-filter: blur(2px);
    -webkit-backdrop-filter: blur(2px);
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 81;
    max-height: 88%;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border-radius: 28px 28px 0 0;
    box-shadow: var(--shadow-float);
    padding-bottom: calc(var(--sab) + 12px);
    will-change: transform;
  }
  .sheet.tall {
    height: 88%;
  }
  .grip {
    padding: 10px 24px 6px;
    touch-action: none;
    flex-shrink: 0;
  }
  .grip span {
    display: block;
    width: 36px;
    height: 4px;
    border-radius: 2px;
    background: var(--line-2);
    margin: 0 auto 14px;
  }
  h2 {
    margin: 0 0 6px;
    font-size: 28px;
    line-height: 1.1;
  }
  .content {
    padding: 4px 24px 8px;
    flex: 1;
    min-height: 0;
  }
</style>
