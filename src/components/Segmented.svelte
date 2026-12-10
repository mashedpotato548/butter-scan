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
    grid-template-columns: repeat(var(--n), 1fr);
    background: var(--bg-2);
    border-radius: 14px;
    padding: 3px;
  }
  .thumb {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc((100% - 6px) / var(--n));
    border-radius: 11px;
    background: var(--surface-2);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 0.5px var(--line);
    transform: translateX(calc(100% * var(--i)));
    transition: transform 0.42s var(--ease);
  }
  button {
    position: relative;
    height: 36px;
    font-size: 13.5px;
    color: var(--ink-2);
    transition: color 0.25s;
    white-space: nowrap;
  }
  button.active {
    color: var(--ink);
    font-weight: 500;
  }
</style>
