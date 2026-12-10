<script lang="ts" generics="T extends string | number | null">
  import { haptic } from '../lib/haptics'
  let {
    value = $bindable(),
    options,
    onchange,
  }: { value: T; options: { value: T; label: string }[]; onchange?: (v: T) => void } = $props()
  const idx = $derived(Math.max(0, options.findIndex((o) => o.value === value)))
</script>

<div class="seg" style:--n={options.length} style:--i={idx}>
  <span class="thumb"></span>
  {#each options as o (o.value)}
    <button class:active={o.value === value} onclick={() => { value = o.value; haptic(); onchange?.(o.value) }}>{o.label}</button>
  {/each}
</div>

<style>
  .seg {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    border-radius: 16px;
    padding: 4px;
    background: var(--paper-2);
  }
  .thumb {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 4px;
    width: calc((100% - 8px) / var(--n));
    border-radius: 12px;
    background: var(--ink);
    transform: translateX(calc(100% * var(--i)));
    transition: transform 0.44s var(--ease);
  }
  button {
    position: relative;
    height: 40px;
    font-size: 15px;
    font-weight: 560;
    font-stretch: 88%;
    color: var(--ink-2);
    transition: color 0.3s;
    white-space: nowrap;
  }
  button.active {
    color: var(--paper);
  }
</style>
