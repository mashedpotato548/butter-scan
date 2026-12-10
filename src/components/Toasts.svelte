<script lang="ts">
  import { toasts } from '../lib/state.svelte'
  import { fly } from 'svelte/transition'
</script>

<div class="wrap">
  {#each toasts.list as t (t.id)}
    <div class="toast" in:fly={{ y: -16, duration: 380 }} out:fly={{ y: -10, duration: 260 }}>{t.text}</div>
  {/each}
</div>

<style>
  .wrap {
    position: fixed;
    top: calc(var(--sat) + 10px);
    left: 0;
    right: 0;
    z-index: 200;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    pointer-events: none;
  }
  .toast {
    background: var(--primary-bg);
    color: var(--primary-ink);
    padding: 11px 18px;
    border-radius: 999px;
    font-size: 14px;
    box-shadow: var(--shadow-float);
    max-width: 86vw;
    text-align: center;
  }
</style>
