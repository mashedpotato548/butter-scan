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
    border-radius: 999px;
    padding: 3px;
    background: var(--paper-2);
  }
  .thumb {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc((100% - 6px) / var(--n));
    border-radius: 999px;
    background: var(--ink);
    transform: translateX(calc(100% * var(--i)));
    transition: transform 0.44s var(--ease);
  }
  button {
    position: relative;
    height: 38px;
    font-size: 14.5px;
    font-weight: 520;
    color: var(--ink-2);
    transition: color 0.3s;
    white-space: nowrap;
  }
  button.active {
    color: var(--paper);
  }
</style>
