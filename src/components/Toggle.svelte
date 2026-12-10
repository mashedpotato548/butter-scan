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
    background: var(--line-2);
    position: relative;
    transition: background 0.3s var(--ease);
    flex-shrink: 0;
  }
  .toggle.on {
    background: var(--ink);
  }
  span {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--surface-2);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
    transition: transform 0.38s var(--ease);
  }
  :global([data-theme='dark']) .toggle.on span {
    background: #121211;
  }
  .on span {
    transform: translateX(20px);
  }
</style>
