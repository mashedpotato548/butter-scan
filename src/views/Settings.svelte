<script lang="ts">
  import { onMount } from 'svelte'
  import Icon from '../components/Icon.svelte'
  import Row from '../components/Row.svelte'
  import Toggle from '../components/Toggle.svelte'
  import Segmented from '../components/Segmented.svelte'
  import Sheet from '../components/Sheet.svelte'
  import { app, pop, push, saveSettings, toast } from '../lib/state.svelte'
  import { biometricAvailable, enroll, verify } from '../lib/lock'
  import { bytes } from '../lib/format'
  import { FILTERS, QUALITIES, type FilterId } from '../lib/types'

  const s = app.settings
  let bio = $state(false)
  let usage = $state<{ used: number; quota: number } | null>(null)
  let persisted = $state(false)
  let cameras = $state<MediaDeviceInfo[]>([])
  let filterOpen = $state<'doc' | 'id' | null>(null)
  let camOpen = $state(false)
  let wmOpen = $state(false)

  onMount(async () => {
    bio = await biometricAvailable()
    const est = await navigator.storage?.estimate?.()
    if (est) usage = { used: est.usage ?? 0, quota: est.quota ?? 0 }
    persisted = (await navigator.storage?.persisted?.()) ?? false
  })

  const save = () => saveSettings()
  const label = (f: FilterId) => FILTERS.find((x) => x.id === f)?.label ?? f

  async function toggleLock(v: boolean) {
    if (v) {
      try {
        const id = await enroll()
        s.lockCredentialId = id
        s.lock = true
        toast('Verrouillage activé')
      } catch {
        s.lock = false
        toast('Activation annulée')
      }
    } else {
      if (s.lockCredentialId && !(await verify(s.lockCredentialId))) { s.lock = true; return }
      s.lock = false
      s.lockCredentialId = null
    }
    await save()
  }

  async function openCameras() {
    try {
      // labels are only exposed once camera permission has been granted
      const tmp = await navigator.mediaDevices.getUserMedia({ video: true })
      tmp.getTracks().forEach((t) => t.stop())
    } catch { /* ignore */ }
    const all = await navigator.mediaDevices.enumerateDevices()
    cameras = all.filter((d) => d.kind === 'videoinput' && !/front|avant|user|facetime/i.test(d.label))
    camOpen = true
  }

  const version = __APP_VERSION__
</script>

<div class="set">
  <header>
    <button class="round quiet" onclick={pop} aria-label="Retour"><Icon name="back" /></button>
  </header>

  <main class="scroll">
    <h1 class="display ttl">Réglages</h1>
    <section>
      <h2 class="title">Apparence</h2>
      <div class="pad">
        <Segmented bind:value={s.theme} onchange={save} options={[{ value: 'system', label: 'Auto' }, { value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }]} />
      </div>
    </section>

    <section>
      <h2 class="title">Numérisation</h2>
      <Row label="Capture automatique" hint="Déclenche dès que le document est stable">
        <Toggle bind:checked={s.autoCapture} onchange={save} />
      </Row>
      <Row label="Filtre des documents" hint={label(s.defaultFilter)} chevron onclick={() => (filterOpen = 'doc')} />
      <Row label="Filtre des pièces d’identité" hint={label(s.idFilter)} chevron onclick={() => (filterOpen = 'id')} />
      <Row label="Objectif" hint={s.cameraId ? 'Personnalisé' : 'Automatique'} chevron onclick={openCameras} />
    </section>

    <section>
      <h2 class="title">PDF</h2>
      <div class="pad">
        <span class="sub">Qualité par défaut</span>
        <Segmented bind:value={s.quality} onchange={save} options={(['light', 'standard', 'max'] as const).map((q) => ({ value: q, label: QUALITIES[q].label }))} />
      </div>
      <div class="pad">
        <span class="sub">Taille maximale par défaut</span>
        <Segmented bind:value={s.maxBytes} onchange={save} options={[{ value: null, label: 'Libre' }, { value: 1_000_000, label: '1 Mo' }, { value: 2_000_000, label: '2 Mo' }, { value: 5_000_000, label: '5 Mo' }]} />
      </div>
      <div class="pad">
        <span class="sub">Format des pages</span>
        <Segmented bind:value={s.pageSize} onchange={save} options={[{ value: 'a4', label: 'A4' }, { value: 'fit', label: 'Ajusté au document' }]} />
      </div>
      <Row label="Texte sélectionnable" hint="Ajoute le texte reconnu dans le PDF">
        <Toggle bind:checked={s.ocrLayer} onchange={save} />
      </Row>
      <Row label="Lecture automatique du texte" hint="Pour rechercher dans vos documents">
        <Toggle bind:checked={s.ocrAuto} onchange={save} />
      </Row>
      <Row label="Texte du filigrane" hint={s.watermarkText} chevron onclick={() => (wmOpen = true)} />
      <Row label="Mes signatures" hint={app.signatures.length ? `${app.signatures.length} enregistrée${app.signatures.length > 1 ? 's' : ''}` : 'Aucune'} chevron onclick={() => push({ name: 'signatures' })} />
    </section>

    <section>
      <h2 class="title">Confidentialité</h2>
      <Row label="Verrouillage" hint={bio ? 'Face ID, empreinte ou code de l’appareil' : 'Non disponible sur cet appareil'}>
        <Toggle checked={s.lock} onchange={toggleLock} />
      </Row>
      {#if s.lock}
        <div class="pad">
          <span class="sub">Verrouiller après</span>
          <Segmented bind:value={s.lockDelay} onchange={save} options={[{ value: 0, label: 'Immédiat' }, { value: 60_000, label: '1 min' }, { value: 300_000, label: '5 min' }]} />
        </div>
      {/if}
      <p class="vow">Vos documents ne quittent jamais ce téléphone. Pas de serveur, pas de compte.</p>
    </section>

    <section>
      <h2 class="title">Stockage</h2>
      <Row label="Espace utilisé" hint={usage ? `${bytes(usage.used)} sur ${bytes(usage.quota)} disponibles` : '—'} />
      <Row label="Stockage protégé" hint={persisted ? 'Le système ne supprimera pas vos documents' : 'Installez l’app sur l’écran d’accueil pour le protéger'} />
    </section>

    <div class="colophon">
      <span class="display">Butter<br />Scan</span>
      <span class="ver num">v{version}</span>
    </div>
  </main>
</div>

<Sheet open={filterOpen !== null} onclose={() => (filterOpen = null)} title={filterOpen === 'id' ? 'Pièces d’identité' : 'Documents'}>
  {#each FILTERS as f (f.id)}
    {@const cur = filterOpen === 'id' ? s.idFilter : s.defaultFilter}
    <Row label={f.label} onclick={() => { if (filterOpen === 'id') s.idFilter = f.id; else s.defaultFilter = f.id; save(); filterOpen = null }}>
      {#if cur === f.id}<span class="tick"><Icon name="check" size={20} /></span>{/if}
    </Row>
  {/each}
</Sheet>

<Sheet bind:open={camOpen} title="Objectif">
  <Row label="Automatique" onclick={() => { s.cameraId = null; save(); camOpen = false }}>
    {#if !s.cameraId}<span class="tick"><Icon name="check" size={20} /></span>{/if}
  </Row>
  {#each cameras as c (c.deviceId)}
    <Row label={c.label || 'Caméra'} onclick={() => { s.cameraId = c.deviceId; save(); camOpen = false }}>
      {#if s.cameraId === c.deviceId}<span class="tick"><Icon name="check" size={20} /></span>{/if}
    </Row>
  {/each}
  <p class="note">Sur iPhone, « Caméra arrière triple » ou « double grand-angle » permet la mise au point de très près (mode macro).</p>
</Sheet>

<Sheet bind:open={wmOpen} title="Filigrane">
  <form class="form" onsubmit={(e) => { e.preventDefault(); save(); wmOpen = false }}>
    <input class="field" bind:value={s.watermarkText} />
    <button class="key key-ink" type="submit">Enregistrer</button>
  </form>
</Sheet>

<style>
  .set {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--paper);
  }
  header {
    display: flex;
    align-items: center;
    padding: calc(var(--sat) + 4px) 10px 0;
  }
  .ttl {
    font-size: 64px;
    line-height: 0.9;
    margin: 4px 0 8px;
  }
  main {
    flex: 1;
    padding: 0 20px calc(var(--sab) + 24px);
  }
  section {
    margin-top: 34px;
  }
  h2 {
    font-size: 24px;
    line-height: 1;
    margin: 0;
    padding-bottom: 10px;
    border-bottom: 2px solid var(--ink);
  }
  .pad {
    padding: 14px 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    border-bottom: 1px solid var(--rule);
  }
  .sub {
    font-size: 14px;
    font-weight: 560;
    color: var(--ink-2);
  }
  .note {
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-3);
    margin: 12px 0 0;
  }
  .vow {
    margin: 14px 0 0;
    padding: 14px 16px;
    border-radius: 18px;
    background: var(--ink);
    color: var(--paper);
    font-size: 14px;
    line-height: 1.45;
    font-weight: 560;
  }
  .tick {
    color: var(--ink);
    display: grid;
  }
  .colophon {
    margin-top: 48px;
    padding: 22px 22px 20px;
    border-radius: 26px;
    background: var(--butter);
    color: var(--butter-ink);
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
  }
  .colophon .display {
    font-size: 52px;
    line-height: 0.86;
  }
  .ver {
    font-size: 13px;
    font-weight: 650;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 8px 0 4px;
  }
</style>
