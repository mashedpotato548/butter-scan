<script lang="ts">
  import { blobUrl } from '../lib/db'

  let {
    key,
    alt = '',
    class: cls = '',
    fit = 'cover',
    onload,
  }: { key: string | null | undefined; alt?: string; class?: string; fit?: 'cover' | 'contain'; onload?: (e: Event) => void } = $props()

  let src = $state<string | null>(null)
  let loaded = $state(false)
  let el: HTMLImageElement | undefined = $state()

  $effect(() => {
    const k = key
    let alive = true
    if (!k) { src = null; return }
    blobUrl(k).then((u) => {
      if (!alive || u === src) return
      loaded = false
      src = u
    })
    return () => { alive = false }
  })

  // cached images can be complete before the load event is attached
  $effect(() => {
    if (el && src && el.complete && el.naturalWidth) loaded = true
  })
</script>

{#if src}
  <img
    bind:this={el}
    {src}
    {alt}
    class={cls}
    class:loaded
    style:object-fit={fit}
    decoding="async"
    draggable="false"
    onload={(e) => { loaded = true; onload?.(e) }}
  />
{:else}
  <div class="ph skeleton {cls}"></div>
{/if}

<style>
  img {
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity 0.35s ease;
  }
  img.loaded {
    opacity: 1;
  }
  .ph {
    width: 100%;
    height: 100%;
  }
</style>
