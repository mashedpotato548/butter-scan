<script lang="ts">
  import { fade } from 'svelte/transition'
  import Icon from '../components/Icon.svelte'
  import { app } from '../lib/state.svelte'
  import { verify } from '../lib/lock'
  import { haptic } from '../lib/haptics'

  let { onunlock }: { onunlock: () => void } = $props()
  let failed = $state(false)
  let busy = $state(false)

  async function unlock() {
    if (busy || !app.settings.lockCredentialId) return
    busy = true
    failed = false
    const ok = await verify(app.settings.lockCredentialId)
    busy = false
    if (ok) { haptic('success'); onunlock() }
    else failed = true
  }
</script>

<div class="lock" out:fade={{ duration: 360 }}>
  <div class="top">
    <h1 class="display">Butter<br />Scan</h1>
    <div class="sheet-a" aria-hidden="true"><span></span><span></span><span></span></div>
  </div>
  <div class="bottom">
    <p class:bad={failed}>{failed ? 'Échec. Réessayez.' : 'Verrouillé'}</p>
    <button class="key key-ink go" onclick={unlock} disabled={busy}>
      <Icon name="faceid" size={22} /> Déverrouiller
    </button>
  </div>
</div>

<style>
  .lock {
    position: fixed;
    inset: 0;
    z-index: 500;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: var(--field);
    color: var(--field-ink);
    padding: calc(var(--sat) + 24px) 20px calc(var(--sab) + 18px);
    overflow: hidden;
  }
  .top {
    position: relative;
    flex: 1;
  }
  h1 {
    position: relative;
    z-index: 1;
    font-size: 92px;
    line-height: 0.88;
    margin: 0;
  }
  .sheet-a {
    position: absolute;
    right: -40px;
    bottom: 40px;
    width: 230px;
    aspect-ratio: 1 / 1.414;
    background: #fff;
    border-radius: 3px;
    box-shadow: var(--sheet-shadow);
    rotate: 5deg;
    padding: 30px 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .sheet-a span {
    height: 8px;
    border-radius: 1px;
    background: #111;
  }
  .sheet-a span:nth-child(1) { width: 55%; height: 10px; }
  .sheet-a span:nth-child(2) { width: 85%; height: 4px; background: #e6e6e3; }
  .sheet-a span:nth-child(3) { width: 70%; height: 4px; background: #e6e6e3; }
  .bottom {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  p {
    font-size: 14px;
    font-weight: 450;
    color: var(--field-ink-2);
    margin: 0 4px;
  }
  p.bad {
    color: var(--signal);
  }
  .go {
    width: 100%;
    height: 58px;
    font-size: 16px;
  }
</style>
