<script lang="ts">
  import { toasts } from '../lib/state.svelte'
  import { fly } from 'svelte/transition'
</script>

<div class="wrap">
  {#each toasts.list as t (t.id)}
    <div class="toast" in:fly={{ y: -20, duration: 420 }} out:fly={{ y: -12, duration: 260 }}>
      <span class="dot"></span>{t.text}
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
    background: #121110;
    color: #f4f1e8;
    padding: 12px 18px 12px 14px;
    border-radius: 16px;
    font-size: 15px;
    font-weight: 520;
    max-width: 88vw;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: #f5da6b;
    flex-shrink: 0;
  }
</style>
