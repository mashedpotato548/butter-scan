<script lang="ts">
  import { toasts } from '../lib/state.svelte'
  import { fly } from 'svelte/transition'
</script>

<div class="wrap">
  {#each toasts.list as t (t.id)}
    <div class="toast" in:fly={{ y: -20, duration: 420 }} out:fly={{ y: -12, duration: 260 }}>
      {t.text}
    </div>
  {/each}
</div>

<style>
  .wrap {
    position: fixed;
    top: calc(var(--sat) + 10px);
    left: 0;
    right: 0;
    z-index: 600;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    pointer-events: none;
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--ink);
    color: var(--paper);
    padding: 12px 20px;
    border-radius: 999px;
    font-size: 14.5px;
    font-weight: 500;
    max-width: 88vw;
  }
</style>
