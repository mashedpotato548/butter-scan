<script lang="ts">
  import { haptic } from '../lib/haptics'
  let { checked = $bindable(false), onchange, label = '' }: { checked?: boolean; onchange?: (v: boolean) => void; label?: string } = $props()
</script>

<button
  class="toggle"
  class:on={checked}
  role="switch"
  aria-checked={checked}
  aria-label={label}
  onclick={() => { checked = !checked; haptic(); onchange?.(checked) }}
>
  <span></span>
</button>

<style>
  .toggle {
    width: 54px;
    height: 32px;
    border-radius: 11px;
    background: var(--paper-2);
    box-shadow: inset 0 0 0 1.5px var(--rule-2);
    position: relative;
    transition: background-color 0.3s var(--ease), box-shadow 0.3s;
    flex-shrink: 0;
  }
  .toggle.on {
    background: var(--ink);
    box-shadow: none;
  }
  span {
    position: absolute;
    top: 4px;
    left: 4px;
    width: 24px;
    height: 24px;
    border-radius: 8px;
    background: var(--ink-3);
    transition: transform 0.4s var(--ease), background-color 0.3s;
  }
  .on span {
    transform: translateX(22px);
    background: var(--butter);
  }
</style>
