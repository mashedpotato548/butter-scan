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
    width: 50px;
    height: 30px;
    border-radius: 999px;
    background: var(--rule-2);
    box-shadow: none;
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
    top: 3px;
    left: 3px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
    transition: transform 0.4s var(--ease), background-color 0.3s;
  }
  .on span {
    transform: translateX(20px);
    background: var(--paper);
  }
</style>
