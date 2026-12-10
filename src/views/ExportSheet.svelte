<script lang="ts">
  import Sheet from '../components/Sheet.svelte'
  import Segmented from '../components/Segmented.svelte'
  import Toggle from '../components/Toggle.svelte'
  import Icon from '../components/Icon.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import { app, toast, queueOcr } from '../lib/state.svelte'
  import { buildPdf } from '../lib/export/pdf'
  import { shareFile, download } from '../lib/share'
  import { plural } from '../lib/format'
  import { haptic } from '../lib/haptics'
  import type { Doc, QualityId } from '../lib/types'

  let { open = $bindable(false), doc }: { open?: boolean; doc: Doc } = $props()

  let quality = $state<QualityId>(app.settings.quality)
  let maxBytes = $state<number | null>(app.settings.maxBytes)
  let textLayer = $state(app.settings.ocrLayer)
  let watermark = $state(false)
  let wmText = $state(app.settings.watermarkText)
  let file = $state<File | null>(null)
  let reached = $state(true)
  let building = $state(false)
  let failed = $state(false)
  let seq = 0
  let timer: ReturnType<typeof setTimeout> | null = null

  const ocrPending = $derived(app.ocrBusy.has(doc.id))

  function schedule(delay = 250) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(rebuild, delay)
  }

  async function rebuild() {
    const my = ++seq
    building = true
    failed = false
    try {
      const r = await buildPdf(doc, {
        quality,
        targetBytes: maxBytes,
        watermark: watermark && wmText.trim() ? wmText.trim() : null,
        textLayer,
        pageSize: app.settings.pageSize,
        layout: doc.layout,
      })
      if (my !== seq) return
      file = r.file
      reached = r.reached
    } catch (e) {
      console.error(e)
      if (my === seq) failed = true
    } finally {
      if (my === seq) building = false
    }
  }

  // rebuild when the sheet opens or any option / the document changes
  $effect(() => {
    if (!open) return
    void [quality, maxBytes, textLayer, watermark, wmText, doc.layout, doc.updatedAt, doc.name, app.rev]
    schedule(file ? 300 : 0)
  })

  $effect(() => {
    if (open && textLayer && !doc.searchText && !app.ocrBusy.has(doc.id)) queueOcr(doc.id, true)
  })

  async function share() {
    if (!file) return
    haptic()
    try {
      const r = await shareFile(file)
      if (r === 'shared') { haptic('success'); open = false }
      else if (r === 'downloaded') toast('PDF enregistré')
    } catch {
      toast('Partage impossible')
    }
  }

  const sizes: { value: number | null; label: string }[] = [
    { value: null, label: 'Libre' },
    { value: 1_000_000, label: '1 Mo' },
    { value: 2_000_000, label: '2 Mo' },
    { value: 5_000_000, label: '5 Mo' },
  ]

  const pageCount = $derived(doc.layout === 'idcard' ? Math.ceil(doc.pageIds.length / 2) : doc.pageIds.length)
  const sizeParts = $derived.by(() => {
    if (!file) return { n: '—', u: '' }
    const b = file.size
    if (b < 1024 * 1024) return { n: String(Math.max(1, Math.round(b / 1024))), u: 'Ko' }
    return { n: (b / 1024 / 1024).toFixed(1).replace('.', ','), u: 'Mo' }
  })
</script>

<Sheet bind:open>
  <div class="head">
    <div class="pv sheet">
      {#key app.rev}<BlobImg key={doc.coverKey} />{/key}
      {#if pageCount > 1}<span class="under"></span>{/if}
    </div>
    <div class="fig">
      <span class="size display num" class:dim={building}>{sizeParts.n}<small>{sizeParts.u}</small></span>
      <span class="what">
        {#if building}<span class="spinner small"></span> Préparation du PDF
        {:else if failed}Le PDF n’a pas pu être créé
        {:else}PDF {app.settings.pageSize === 'a4' ? 'A4' : ''}, {plural(pageCount, 'page')}{#if !reached}<em>, au plus léger possible</em>{/if}
        {/if}
      </span>
      <span class="fname">{doc.name}.pdf</span>
    </div>
  </div>

  <div class="group">
    <span class="label">Qualité</span>
    <Segmented bind:value={quality} options={[{ value: 'light', label: 'Légère' }, { value: 'standard', label: 'Standard' }, { value: 'max', label: 'Maximale' }]} />
  </div>

  <div class="group">
    <span class="label">Poids maximal</span>
    <Segmented bind:value={maxBytes} options={sizes} />
  </div>

  <div class="line">
    <div><span>Texte sélectionnable</span><small>{ocrPending ? 'Lecture du texte en cours' : 'On peut chercher et copier dans le PDF'}</small></div>
    <Toggle bind:checked={textLayer} />
  </div>

  <div class="line">
    <div><span>Filigrane</span><small>Empêche la réutilisation de vos copies</small></div>
    <Toggle bind:checked={watermark} />
  </div>
  {#if watermark}
    <input class="field wm" bind:value={wmText} placeholder="Dossier de location, agence X, décembre 2026" />
  {/if}

  <div class="actions">
    <button class="key key-line dl" onclick={() => file && download(file)} disabled={!file || building} aria-label="Enregistrer dans Fichiers">
      <Icon name="download" size={22} />
    </button>
    <button class="key key-butter go" onclick={share} disabled={!file || building}>
      {#if building}<span class="spinner"></span>{:else}Partager <Icon name="arrow" size={20} stroke={2} />{/if}
    </button>
  </div>
  <p class="foot">WhatsApp, Mail, AirDrop et Fichiers sont dans le menu de partage.</p>
</Sheet>

<style>
  .head {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    gap: 20px;
    align-items: end;
    padding: 2px 0 22px;
  }
  .pv {
    position: relative;
    width: 92px;
    aspect-ratio: 1 / 1.414;
    transform: rotate(-2deg);
  }
  .pv :global(img) {
    object-position: top;
  }
  .under {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: #fff;
    border-radius: 2px;
    box-shadow: var(--sheet-shadow);
    transform: translate(5px, 4px) rotate(3deg);
  }
  .fig {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .size {
    font-size: 72px;
    line-height: 0.8;
    transition: opacity 0.3s;
  }
  .size.dim {
    opacity: 0.25;
  }
  .size small {
    font-family: var(--font);
    font-size: 16px;
    letter-spacing: 0;
    margin-left: 6px;
    font-weight: 450;
    color: var(--ink-2);
  }
  .what {
    font-size: 14.5px;
    font-weight: 500;
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
  }
  .what em {
    font-style: normal;
    color: var(--signal);
  }
  .fname {
    font-size: 13.5px;
    color: var(--ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .spinner.small {
    width: 13px;
    height: 13px;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 16px;
  }
  .label {
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 0;
    border-top: 1px solid var(--rule);
  }
  .line div {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .line span {
    font-size: 16px;
    font-weight: 500;
  }
  .line small {
    font-size: 13.5px;
    color: var(--ink-3);
  }
  .wm {
    width: 100%;
    margin: 0 0 8px;
  }
  .actions {
    display: grid;
    grid-template-columns: 58px minmax(0, 1fr);
    gap: 8px;
    margin-top: 12px;
  }
  .dl {
    height: 58px;
    padding: 0;
  }
  .go {
    height: 58px;
    font-size: 16px;
    font-weight: 560;
  }
  .foot {
    font-size: 13px;
    color: var(--ink-3);
    margin: 12px 0 0;
    text-align: center;
  }
</style>
