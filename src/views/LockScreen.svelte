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
  <div class="mark">
    <span></span><span></span><span></span><span></span>
  </div>
  <h1 class="serif">Butter Scan</h1>
  <p>{failed ? 'Échec de l’authentification' : 'Vos documents sont protégés'}</p>
  <button class="btn btn-primary" onclick={unlock} disabled={busy}>
    <Icon name="faceid" size={22} /> Déverrouiller
  </button>
</div>

<style>
  .lock {
    position: fixed;
    inset: 0;
    z-index: 500;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: var(--bg);
  }
  .mark {
    position: relative;
    width: 56px;
    height: 70px;
    margin-bottom: 18px;
  }
  .mark span {
    position: absolute;
    width: 14px;
    height: 14px;
    border: 0 solid var(--accent);
  }
  .mark span:nth-child(1) { top: 0; left: 0; border-top-width: 1.5px; border-left-width: 1.5px; }
  .mark span:nth-child(2) { top: 0; right: 0; border-top-width: 1.5px; border-right-width: 1.5px; }
  .mark span:nth-child(3) { bottom: 0; right: 0; border-bottom-width: 1.5px; border-right-width: 1.5px; }
  .mark span:nth-child(4) { bottom: 0; left: 0; border-bottom-width: 1.5px; border-left-width: 1.5px; }
  h1 {
    font-size: 40px;
    margin: 0;
  }
  p {
    color: var(--ink-3);
    font-size: 14.5px;
    margin: 0 0 30px;
  }
</style>
