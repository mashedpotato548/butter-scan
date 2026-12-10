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

  function slide(node: HTMLElement, { duration = 440 } = {}) {
    return {
      duration,
      css: (t: number) => {
        const e = 1 - Math.pow(1 - t, 4)
        return `transform: translate3d(0, ${(1 - e) * 104}%, 0)`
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
    const d = e.clientY - startY
    // rubber band upwards, free downwards
    dragY = d > 0 ? d : -Math.sqrt(-d) * 2
  }
  function up() {
    if (!dragging) return
    dragging = false
    const h = panel?.offsetHeight ?? 400
    if (dragY > Math.min(130, h * 0.28)) close()
    dragY = 0
  }
</script>

{#if open}
  <div class="scrim" transition:fade={{ duration: 260 }} onclick={close} role="presentation"></div>
  <div
    class="panel"
    class:tall
    bind:this={panel}
    transition:slide
    style:transform={dragY ? `translate3d(0, ${dragY}px, 0)` : undefined}
    style:transition={dragging ? 'none' : 'transform 0.42s var(--ease)'}
    role="dialog"
    aria-modal="true"
    aria-label={title}
  >
    <div class="grip" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="presentation">
      <span class="bar"></span>
      {#if title}<h2 class="title">{title}</h2>{/if}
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
  }
  .panel {
    position: fixed;
    left: 6px;
    right: 6px;
    bottom: calc(var(--sab) + 6px);
    z-index: 81;
    max-height: calc(92% - var(--sat));
    display: flex;
    flex-direction: column;
    background: var(--paper);
    color: var(--ink);
    border-radius: 30px;
    padding-bottom: 10px;
    will-change: transform;
    box-shadow: 0 -1px 0 var(--rule);
  }
  .panel.tall {
    height: calc(92% - var(--sat));
  }
  .grip {
    padding: 10px 24px 4px;
    touch-action: none;
    flex-shrink: 0;
  }
  .bar {
    display: block;
    width: 36px;
    height: 4px;
    border-radius: 3px;
    background: var(--rule-2);
    margin: 0 auto 16px;
  }
  h2 {
    margin: 0 0 8px;
    font-family: var(--display);
    font-size: 34px;
    font-weight: 400;
    letter-spacing: -0.02em;
    line-height: 1;
  }
  .content {
    padding: 4px 24px 8px;
    flex: 1;
    min-height: 0;
  }
</style>
