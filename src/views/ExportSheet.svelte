<script lang="ts">
  import Sheet from '../components/Sheet.svelte'
  import Segmented from '../components/Segmented.svelte'
  import Toggle from '../components/Toggle.svelte'
  import Icon from '../components/Icon.svelte'
  import { app, toast, queueOcr } from '../lib/state.svelte'
  import { buildPdf } from '../lib/export/pdf'
  import { shareFile, download } from '../lib/share'
  import { bytes, plural } from '../lib/format'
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
</script>

<Sheet bind:open title="Envoyer">
  <div class="file">
    <div class="ficon"><Icon name="pdf" size={26} /></div>
    <div class="finfo">
      <span class="fname">{doc.name}.pdf</span>
      <span class="fmeta">
        {#if building}<span class="spinner small"></span> Préparation…
        {:else if failed}Erreur de génération
        {:else if file}{plural(doc.layout === 'idcard' ? Math.ceil(doc.pageIds.length / 2) : doc.pageIds.length, 'page')} · {bytes(file.size)}{#if !reached} · <em>taille cible non atteinte</em>{/if}
        {/if}
      </span>
    </div>
  </div>

  <div class="group">
    <span class="label">Qualité</span>
    <Segmented bind:value={quality} options={[{ value: 'light', label: 'Légère' }, { value: 'standard', label: 'Standard' }, { value: 'max', label: 'Maximale' }]} />
  </div>

  <div class="group">
    <span class="label">Taille maximale</span>
    <Segmented bind:value={maxBytes} options={sizes} />
  </div>

  <div class="line">
    <div><span>Texte sélectionnable</span><small>{ocrPending ? 'Lecture du texte en cours…' : 'Recherche et copie dans le PDF'}</small></div>
    <Toggle bind:checked={textLayer} />
  </div>

  <div class="line">
    <div><span>Filigrane</span><small>Protège vos copies contre la fraude</small></div>
    <Toggle bind:checked={watermark} />
  </div>
  {#if watermark}
    <input class="field wm" bind:value={wmText} placeholder="Ex. : Dossier de location – Agence X – 12/2026" />
  {/if}

  <div class="actions">
    <button class="btn btn-ghost" onclick={() => file && download(file)} disabled={!file || building} aria-label="Enregistrer">
      <Icon name="download" size={20} />
    </button>
    <button class="btn btn-primary go" onclick={share} disabled={!file || building}>
      {#if building}<span class="spinner"></span>{:else}<Icon name="share" size={20} /> Partager{/if}
    </button>
  </div>
  <p class="foot">WhatsApp, Mail, AirDrop, Fichiers… apparaissent dans le menu de partage.</p>
</Sheet>

<style>
  .file {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 6px 0 18px;
  }
  .ficon {
    width: 48px;
    height: 58px;
    border-radius: 6px;
    display: grid;
    place-items: center;
    background: var(--bg-2);
    color: var(--accent);
  }
  .finfo {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .fname {
    font-weight: 500;
    font-size: 15px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fmeta {
    font-size: 13px;
    color: var(--ink-3);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .fmeta em {
    color: var(--danger);
    font-style: normal;
  }
  .spinner.small {
    width: 12px;
    height: 12px;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 18px;
  }
  .label {
    font-size: 12px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 12px 0;
    border-top: 1px solid var(--line);
  }
  .line div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .line span {
    font-size: 15.5px;
  }
  .line small {
    font-size: 12.5px;
    color: var(--ink-3);
  }
  .wm {
    width: 100%;
    margin: 2px 0 8px;
  }
  .actions {
    display: flex;
    gap: 10px;
    margin-top: 14px;
  }
  .actions .btn-ghost {
    width: 52px;
    padding: 0;
  }
  .go {
    flex: 1;
  }
  .foot {
    text-align: center;
    font-size: 12px;
    color: var(--ink-3);
    margin: 12px 0 0;
  }
</style>
