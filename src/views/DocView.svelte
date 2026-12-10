<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fade, fly } from 'svelte/transition'
  import Icon from '../components/Icon.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import Sheet from '../components/Sheet.svelte'
  import Row from '../components/Row.svelte'
  import Toggle from '../components/Toggle.svelte'
  import ExportSheet from './ExportSheet.svelte'
  import PagesSheet from './PagesSheet.svelte'
  import {
    app, getDoc, pop, push, toast, updatePage, renameDoc, moveDoc, deleteDoc, setLayout, ocrPage, queueOcr,
  } from '../lib/state.svelte'
  import { pages as pagesDb, blobUrl } from '../lib/db'
  import { vision } from '../lib/vision/vision'
  import { getBlob } from '../lib/db'
  import { haptic } from '../lib/haptics'
  import { FILTERS, type FilterId, type Page, type Rotation } from '../lib/types'

  let { screen }: { screen: { id: string; page?: number } } = $props()

  const doc = $derived(getDoc(screen.id))
  let pages = $state<Page[]>([])
  let index = $state(0)
  let pager: HTMLDivElement | undefined = $state()
  let panel = $state<'tools' | 'filters'>('tools')
  let working = $state(false)
  let previews = $state<{ filter: FilterId; url: string }[]>([])
  let exportOpen = $state(false)
  let pagesOpen = $state(false)
  let moreOpen = $state(false)
  let renameOpen = $state(false)
  let moveOpen = $state(false)
  let textOpen = $state(false)
  let textBusy = $state(false)
  let newName = $state('')

  const current = $derived(pages[index])

  async function load() {
    const d = getDoc(screen.id)
    if (!d) return
    pages = await pagesDb.ofDoc(d)
    if (index >= pages.length) index = Math.max(0, pages.length - 1)
  }

  $effect(() => {
    void app.rev
    void doc?.pageIds.join()
    load()
  })

  let availW = $state(300)
  let availH = $state(400)
  function fitBox(p: Page) {
    const s = Math.min(availW / p.width, availH / p.height)
    return { w: Math.round(p.width * s), h: Math.round(p.height * s) }
  }

  onMount(() => {
    const ro = new ResizeObserver(() => {
      if (!pager) return
      availW = pager.clientWidth - 52
      availH = pager.clientHeight - 24
    })
    if (pager) ro.observe(pager)
    ;(async () => {
      await load()
      if (screen.page) {
        index = Math.min(screen.page, pages.length - 1)
        await tick()
        pager?.scrollTo({ left: index * pager.clientWidth, behavior: 'instant' as ScrollBehavior })
      }
    })()
    return () => ro.disconnect()
  })

  function onScroll() {
    if (!pager) return
    const i = Math.round(pager.scrollLeft / pager.clientWidth)
    if (i !== index && i >= 0 && i < pages.length) {
      index = i
      if (panel === 'filters') void loadPreviews()
    }
  }

  function goTo(i: number) {
    pager?.scrollTo({ left: i * pager.clientWidth, behavior: 'smooth' })
  }

  // ---- edits -----------------------------------------------------------------------
  async function edit(change: Partial<Pick<Page, 'filter' | 'rotation'>>, page = current) {
    if (!doc || !page) return
    working = true
    try {
      const np = await updatePage(doc, page, change)
      pages = pages.map((p) => (p.id === np.id ? np : p))
    } catch (e) {
      toast('Modification impossible')
      console.error(e)
    } finally {
      working = false
    }
  }

  function rotateCurrent() {
    haptic()
    edit({ rotation: (((current.rotation + 90) % 360) as Rotation) })
  }

  async function loadPreviews() {
    const p = current
    if (!p) return
    previews.forEach((x) => URL.revokeObjectURL(x.url))
    previews = []
    const original = await getBlob(p.originalKey)
    if (!original) return
    const res = await vision.previews({
      key: p.originalKey,
      original,
      quad: p.quad,
      rotation: p.rotation,
      forceAspect: p.forceAspect,
      filters: FILTERS.map((f) => f.id),
      size: 200,
    })
    if (current?.id !== p.id) return
    previews = res.map((r) => ({ filter: r.filter, url: URL.createObjectURL(r.blob) }))
  }

  function openFilters() {
    haptic()
    panel = 'filters'
    void loadPreviews()
  }

  async function applyAll() {
    const f = current.filter
    haptic()
    working = true
    try {
      for (const p of pages) if (p.filter !== f) await edit({ filter: f }, p)
      toast('Filtre appliqué à toutes les pages')
    } finally {
      working = false
    }
  }

  async function openText() {
    textOpen = true
    if (current?.ocr) return
    textBusy = true
    try {
      const np = await ocrPage(current)
      pages = pages.map((p) => (p.id === np.id ? np : p))
    } catch {
      toast('Lecture du texte impossible')
    } finally {
      textBusy = false
    }
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(current?.ocr?.text ?? '')
      haptic('success')
      toast('Texte copié')
    } catch {
      toast('Copie impossible')
    }
  }

  function annotate(tool: 'signature' | 'redact') {
    haptic()
    if (tool === 'signature' && !app.signatures.length) {
      push({ name: 'signatures' })
      toast('Créez d’abord votre signature')
      return
    }
    push({ name: 'annotate', docId: screen.id, pageId: current.id, tool })
  }

  async function removeDoc() {
    if (!doc || !confirm('Supprimer ce document ? Cette action est définitive.')) return
    moreOpen = false
    await deleteDoc(doc)
    pop()
    toast('Document supprimé')
  }

  const tools = [
    { id: 'crop', icon: 'crop', label: 'Recadrer' },
    { id: 'filter', icon: 'filter', label: 'Filtres' },
    { id: 'rotate', icon: 'rotate', label: 'Pivoter' },
    { id: 'sign', icon: 'sign', label: 'Signer' },
    { id: 'redact', icon: 'redact', label: 'Masquer' },
    { id: 'text', icon: 'text', label: 'Texte' },
  ]
  function tool(id: string) {
    if (!current) return
    if (id === 'crop') { haptic(); push({ name: 'crop', docId: screen.id, pageId: current.id }) }
    else if (id === 'filter') openFilters()
    else if (id === 'rotate') rotateCurrent()
    else if (id === 'sign') annotate('signature')
    else if (id === 'redact') annotate('redact')
    else if (id === 'text') openText()
  }

  const sigUrls = $state<Record<string, string>>({})
  $effect(() => {
    for (const s of app.signatures) if (!sigUrls[s.id]) blobUrl(s.key).then((u) => u && (sigUrls[s.id] = u))
  })
</script>

<div class="doc">
  <header>
    <button class="icon-btn" onclick={pop} aria-label="Retour"><Icon name="back" /></button>
    <button class="title" onclick={() => { newName = doc?.name ?? ''; renameOpen = true }}>
      <span class="name">{doc?.name ?? ''}</span>
      <span class="eyebrow">{pages.length > 1 ? `Page ${index + 1} sur ${pages.length}` : doc?.kind === 'idcard' ? 'Identité' : 'Document'}</span>
    </button>
    <button class="icon-btn" onclick={() => (moreOpen = true)} aria-label="Plus"><Icon name="more" size={26} stroke={2.2} /></button>
  </header>

  <div class="pager" bind:this={pager} onscroll={onScroll}>
    {#each pages as p, i (p.id)}
      {@const box = fitBox(p)}
      <div class="slide">
        <div class="pagebox" style:width="{box.w}px" style:height="{box.h}px" class:dim={working && i === index}>
          <BlobImg key={p.processedKey} fit="contain" />
          {#each p.overlays as o (o.id)}
            {#if o.kind === 'redact'}
              <span class="redact" style:left="{o.x * 100}%" style:top="{o.y * 100}%" style:width="{o.w * 100}%" style:height="{o.h * 100}%"></span>
            {:else if o.signatureId && sigUrls[o.signatureId]}
              <img class="sig" src={sigUrls[o.signatureId]} alt="" style:left="{o.x * 100}%" style:top="{o.y * 100}%" style:width="{o.w * 100}%" style:height="{o.h * 100}%" />
            {/if}
          {/each}
          {#if doc?.kind === 'idcard'}<span class="tag">{i % 2 === 0 ? 'Recto' : 'Verso'}</span>{/if}
        </div>
      </div>
    {/each}
    {#if working}<div class="work" transition:fade={{ duration: 150 }}><div class="spinner"></div></div>{/if}
  </div>

  {#if pages.length > 1}
    <div class="dots">
      {#each pages as p, i (p.id)}<button class:on={i === index} onclick={() => goTo(i)} aria-label="Page {i + 1}"></button>{/each}
    </div>
  {/if}

  <footer>
    {#if panel === 'tools'}
      <div class="tools" in:fly={{ y: 20, duration: 320 }}>
        {#each tools as t (t.id)}
          <button class="tool" onclick={() => tool(t.id)} disabled={!current}>
            <Icon name={t.icon} size={23} />
            <span>{t.label}</span>
          </button>
        {/each}
      </div>
      <div class="cta">
        <button class="btn btn-quiet pages-btn" onclick={() => { haptic(); pagesOpen = true }}>
          <Icon name="pages" size={18} /> {pages.length}
        </button>
        <button class="btn btn-primary send" onclick={() => { haptic(); exportOpen = true }} disabled={!pages.length}>
          <Icon name="share" size={20} /> Envoyer le PDF
        </button>
      </div>
    {:else}
      <div class="filters" in:fly={{ y: 20, duration: 320 }}>
        {#each FILTERS as f (f.id)}
          {@const pv = previews.find((x) => x.filter === f.id)}
          <button class="fchip" class:on={current?.filter === f.id} onclick={() => { haptic(); edit({ filter: f.id }) }}>
            <span class="fimg">{#if pv}<img src={pv.url} alt="" in:fade={{ duration: 250 }} />{:else}<span class="skeleton"></span>{/if}</span>
            <span>{f.label}</span>
          </button>
        {/each}
      </div>
      <div class="cta">
        {#if pages.length > 1}
          <button class="btn btn-ghost" onclick={applyAll}>Appliquer partout</button>
        {/if}
        <button class="btn btn-primary" style="flex:1" onclick={() => { panel = 'tools'; haptic() }}>Terminé</button>
      </div>
    {/if}
  </footer>
</div>

{#if doc}
  <ExportSheet bind:open={exportOpen} {doc} />
  <PagesSheet bind:open={pagesOpen} {doc} onpick={(i) => { pagesOpen = false; setTimeout(() => goTo(i), 200) }} />
{/if}

<Sheet bind:open={moreOpen} title={doc?.name ?? ''}>
  <Row icon="edit" label="Renommer" onclick={() => { moreOpen = false; newName = doc?.name ?? ''; renameOpen = true }} />
  <Row icon="folder" label="Déplacer" hint={app.folders.find((f) => f.id === doc?.folderId)?.name ?? 'Aucun dossier'} onclick={() => { moreOpen = false; moveOpen = true }} />
  <Row icon="plus" label="Ajouter des pages" onclick={() => { moreOpen = false; push({ name: 'camera', mode: 'doc', appendTo: screen.id }) }} />
  {#if pages.length >= 2}
    <Row icon="id" label="Recto/verso sur une page" hint="Format carte d’identité, à taille réelle">
      <Toggle checked={doc?.layout === 'idcard'} onchange={(v) => doc && setLayout(doc, v ? 'idcard' : 'pages')} />
    </Row>
  {/if}
  <Row icon="text" label="Relire le texte de tout le document" onclick={() => { moreOpen = false; if (doc) { queueOcr(doc.id, true); toast('Lecture du texte en cours…') } }} />
  <Row icon="trash" label="Supprimer le document" danger onclick={removeDoc} />
</Sheet>

<Sheet bind:open={renameOpen} title="Renommer">
  <form class="form" onsubmit={async (e) => { e.preventDefault(); if (doc) await renameDoc(doc, newName); renameOpen = false }}>
    <input class="field" bind:value={newName} />
    <div class="chips">
      {#each ['Facture', 'Contrat', 'Reçu', 'Attestation', 'Bulletin de salaire', 'Ordonnance', 'Avis d’imposition', 'Justificatif de domicile'] as s (s)}
        <button type="button" onclick={() => (newName = s)}>{s}</button>
      {/each}
    </div>
    <button class="btn btn-primary" type="submit">Enregistrer</button>
  </form>
</Sheet>

<Sheet bind:open={moveOpen} title="Déplacer vers">
  <Row icon="grid" label="Aucun dossier" onclick={async () => { if (doc) await moveDoc(doc, null); moveOpen = false }} />
  {#each app.folders as f (f.id)}
    <Row icon="folder" label={f.name} onclick={async () => { if (doc) await moveDoc(doc, f.id); moveOpen = false; toast(`Déplacé dans ${f.name}`) }} />
  {/each}
</Sheet>

<Sheet bind:open={textOpen} title="Texte de la page" tall>
  {#if textBusy}
    <div class="ocr-wait"><div class="spinner"></div><p>Lecture du texte…<br /><small>Tout se passe sur votre téléphone.</small></p></div>
  {:else if current?.ocr?.text}
    <pre class="ocr-text">{current.ocr.text}</pre>
    <button class="btn btn-primary full" onclick={copyText}><Icon name="copy" size={18} /> Copier le texte</button>
  {:else}
    <p class="muted">Aucun texte détecté sur cette page.</p>
  {/if}
</Sheet>

<style>
  .doc {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  header {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: calc(var(--sat) + 4px) 8px 4px;
    flex-shrink: 0;
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }
  .title .name {
    font-family: var(--serif);
    font-size: 22px;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .title .eyebrow {
    font-size: 10px;
  }
  .pager {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    overflow-x: auto;
    overflow-y: hidden;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
  }
  .pager::-webkit-scrollbar {
    display: none;
  }
  .slide {
    flex: 0 0 100%;
    scroll-snap-align: center;
    scroll-snap-stop: always;
    display: grid;
    place-items: center;
    padding: 14px 26px 10px;
    min-width: 0;
  }
  .pagebox {
    position: relative;
    background: var(--surface-2);
    box-shadow: var(--shadow-paper);
    border-radius: 3px;
    overflow: hidden;
    transition: opacity 0.3s;
  }
  .pagebox.dim {
    opacity: 0.55;
  }
  .redact {
    position: absolute;
    background: #000;
  }
  .sig {
    position: absolute;
    object-fit: contain;
  }
  .tag {
    position: absolute;
    top: 8px;
    left: 8px;
    font-size: 10px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    padding: 4px 8px;
    border-radius: 999px;
  }
  .work {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .dots {
    display: flex;
    justify-content: center;
    gap: 7px;
    padding: 6px 0 2px;
    flex-shrink: 0;
  }
  .dots button {
    width: 6px;
    height: 6px;
    border-radius: 3px;
    background: var(--line-2);
    transition: all 0.35s var(--ease);
  }
  .dots button.on {
    width: 18px;
    background: var(--ink);
  }
  footer {
    flex-shrink: 0;
    padding: 6px 0 calc(var(--sab) + 12px);
  }
  .tools {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    padding: 4px 8px 12px;
  }
  .tool {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 8px 0;
    font-size: 11px;
    color: var(--ink-2);
    border-radius: 14px;
    transition: transform 0.3s var(--ease-out), background 0.2s;
  }
  .tool :global(svg) {
    color: var(--ink);
  }
  .tool:active {
    transform: scale(0.92);
    background: var(--line);
  }
  .cta {
    display: flex;
    gap: 10px;
    padding: 0 20px;
  }
  .send {
    flex: 1;
  }
  .pages-btn {
    padding: 0 20px;
    gap: 8px;
  }
  .filters {
    display: flex;
    gap: 12px;
    overflow-x: auto;
    padding: 4px 20px 14px;
    scrollbar-width: none;
  }
  .filters::-webkit-scrollbar {
    display: none;
  }
  .fchip {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--ink-2);
    flex-shrink: 0;
  }
  .fimg {
    width: 62px;
    height: 80px;
    border-radius: 8px;
    overflow: hidden;
    background: var(--bg-2);
    box-shadow: 0 0 0 1px var(--line);
    transition: box-shadow 0.25s, transform 0.3s var(--ease);
  }
  .fimg img,
  .fimg .skeleton {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .fchip.on {
    color: var(--ink);
    font-weight: 500;
  }
  .fchip.on .fimg {
    box-shadow: 0 0 0 2px var(--accent);
    transform: translateY(-2px);
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 8px 0 4px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chips button {
    padding: 8px 13px;
    border-radius: 999px;
    font-size: 13.5px;
    box-shadow: inset 0 0 0 1px var(--line-2);
    color: var(--ink-2);
  }
  .chips button:active {
    background: var(--line);
  }
  .ocr-wait {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    padding: 50px 0;
    text-align: center;
    color: var(--ink-2);
  }
  .ocr-wait small {
    color: var(--ink-3);
  }
  .ocr-text {
    white-space: pre-wrap;
    font-family: var(--sans);
    font-size: 15px;
    line-height: 1.6;
    margin: 0 0 20px;
    -webkit-user-select: text;
    user-select: text;
  }
  .full {
    width: 100%;
    position: sticky;
    bottom: 0;
  }
  .muted {
    color: var(--ink-3);
    padding: 30px 0;
    text-align: center;
  }
</style>
