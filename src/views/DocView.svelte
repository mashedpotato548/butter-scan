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
    app, nav, getDoc, pop, push, toast, updatePage, renameDoc, moveDoc, deleteDoc, setLayout, ocrPage, queueOcr, morphPainted,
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
      availW = pager.clientWidth - 48
      availH = pager.clientHeight - 28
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

  const isTop = $derived(nav.stack[nav.stack.length - 1] === screen || (nav.stack[nav.stack.length - 1] as { id?: string }).id === screen.id)
</script>

<div class="doc">
  <header>
    <button class="round quiet" onclick={pop} aria-label="Retour"><Icon name="back" size={22} /></button>
    <button class="title-btn" onclick={() => { newName = doc?.name ?? ''; renameOpen = true }}>
      <span class="display name">{doc?.name ?? ''}</span>
    </button>
    <button class="round quiet" onclick={() => (moreOpen = true)} aria-label="Plus"><Icon name="more" size={24} stroke={2.6} /></button>
  </header>

  <div class="pager" bind:this={pager} onscroll={onScroll}>
    {#each pages as p, i (p.id)}
      {@const box = fitBox(p)}
      <div class="slide">
        <div
          class="pagebox sheet"
          style:width="{box.w}px"
          style:height="{box.h}px"
          style:view-transition-name={nav.morph === screen.id && isTop && i === index ? 'doc-sheet' : undefined}
          class:dim={working && i === index}
        >
          <BlobImg key={p.processedKey} fit="contain" onload={() => { if (i === index) morphPainted() }} />
          {#each p.overlays as o (o.id)}
            {#if o.kind === 'redact'}
              <span class="redact" style:left="{o.x * 100}%" style:top="{o.y * 100}%" style:width="{o.w * 100}%" style:height="{o.h * 100}%"></span>
            {:else if o.signatureId && sigUrls[o.signatureId]}
              <img class="sig" src={sigUrls[o.signatureId]} alt="" style:left="{o.x * 100}%" style:top="{o.y * 100}%" style:width="{o.w * 100}%" style:height="{o.h * 100}%" />
            {/if}
          {/each}
          {#if working && i === index}<span class="scanbar"></span>{/if}
        </div>
      </div>
    {/each}
  </div>

  <div class="strip">
    <span class="folio display num">{pages.length ? index + 1 : 0}<small>/{pages.length}</small></span>
    {#if doc?.kind === 'idcard' || doc?.layout === 'idcard'}
      <span class="side-label">{index % 2 === 0 ? 'Recto' : 'Verso'}</span>
    {/if}
    <div class="minimap">
      {#each pages as p, i (p.id)}
        <button class="tile" class:on={i === index} onclick={() => goTo(i)} aria-label="Page {i + 1}"></button>
      {/each}
    </div>
  </div>

  <div class="deck">
    {#if panel === 'tools'}
      <div class="tools" in:fade={{ duration: 200 }}>
        {#each tools as t (t.id)}
          <button class="tool" onclick={() => tool(t.id)} disabled={!current}>
            <Icon name={t.icon} size={22} />
            <span>{t.label}</span>
          </button>
        {/each}
      </div>
      <div class="row2">
        <button class="key key-deck pages-key" onclick={() => { haptic(); pagesOpen = true }} aria-label="Pages">
          <Icon name="pages" size={20} stroke={1.5} /><span class="num">{pages.length}</span>
        </button>
        <button class="key key-butter send" onclick={() => { haptic('medium'); exportOpen = true }} disabled={!pages.length}>
          Envoyer le PDF <Icon name="arrow" size={19} stroke={1.6} />
        </button>
      </div>
    {:else}
      <div class="filters" in:fade={{ duration: 200 }}>
        {#each FILTERS as f (f.id)}
          {@const pv = previews.find((x) => x.filter === f.id)}
          <button class="fchip" class:on={current?.filter === f.id} onclick={() => { haptic(); edit({ filter: f.id }) }}>
            <span class="fimg">{#if pv}<img src={pv.url} alt="" in:fade={{ duration: 250 }} />{:else}<span class="skeleton"></span>{/if}</span>
            <span>{f.label}</span>
          </button>
        {/each}
      </div>
      <div class="row2">
        {#if pages.length > 1}
          <button class="key key-deck" onclick={applyAll}>Toutes les pages</button>
        {/if}
        <button class="key key-butter send" onclick={() => { panel = 'tools'; haptic() }}>Terminé</button>
      </div>
    {/if}
  </div>
</div>

{#if doc}
  <ExportSheet bind:open={exportOpen} {doc} />
  <PagesSheet bind:open={pagesOpen} {doc} onpick={(i) => { pagesOpen = false; setTimeout(() => goTo(i), 200) }} />
{/if}

<Sheet bind:open={moreOpen} title={doc?.name ?? ''}>
  <Row icon="edit" label="Renommer" onclick={() => { moreOpen = false; newName = doc?.name ?? ''; renameOpen = true }} />
  <Row icon="folder" label="Classer" hint={app.folders.find((f) => f.id === doc?.folderId)?.name ?? 'Aucun dossier'} onclick={() => { moreOpen = false; moveOpen = true }} />
  <Row icon="sheetplus" label="Ajouter des pages" onclick={() => { moreOpen = false; push({ name: 'camera', mode: 'doc', appendTo: screen.id }) }} />
  {#if pages.length >= 2}
    <Row icon="id" label="Recto et verso sur une page" hint="Format carte d’identité, à taille réelle">
      <Toggle checked={doc?.layout === 'idcard'} onchange={(v) => doc && setLayout(doc, v ? 'idcard' : 'pages')} />
    </Row>
  {/if}
  <Row icon="text" label="Relire tout le texte" hint="Pour la recherche et le PDF" onclick={() => { moreOpen = false; if (doc) { queueOcr(doc.id, true); toast('Lecture du texte en cours') } }} />
  <Row icon="trash" label="Supprimer le document" danger onclick={removeDoc} />
</Sheet>

<Sheet bind:open={renameOpen} title="Nom du document">
  <form class="form" onsubmit={async (e) => { e.preventDefault(); if (doc) await renameDoc(doc, newName); renameOpen = false }}>
    <input class="field" bind:value={newName} />
    <div class="chips">
      {#each ['Facture', 'Contrat', 'Reçu', 'Attestation', 'Bulletin de salaire', 'Ordonnance', 'Avis d’imposition', 'Justificatif de domicile', 'Bail', 'Carte d’identité'] as c (c)}
        <button type="button" class:on={newName === c} onclick={() => { newName = c; haptic() }}>{c}</button>
      {/each}
    </div>
    <button class="key key-ink" type="submit">Enregistrer</button>
  </form>
</Sheet>

<Sheet bind:open={moveOpen} title="Classer dans">
  <Row icon="grid" label="Aucun dossier" onclick={async () => { if (doc) await moveDoc(doc, null); moveOpen = false }} />
  {#each app.folders as f (f.id)}
    <Row icon="folder" label={f.name} onclick={async () => { if (doc) await moveDoc(doc, f.id); moveOpen = false; toast(`Classé dans ${f.name}`) }} />
  {/each}
</Sheet>

<Sheet bind:open={textOpen} title="Texte de la page" tall>
  {#if textBusy}
    <div class="ocr-wait">
      <div class="feed"><span></span></div>
      <p>Lecture du texte<br /><small>Tout se passe sur votre téléphone.</small></p>
    </div>
  {:else if current?.ocr?.text}
    <pre class="ocr-text">{current.ocr.text}</pre>
    <button class="key key-ink full" onclick={copyText}><Icon name="copy" size={18} /> Copier le texte</button>
  {:else}
    <p class="muted">Aucun texte lisible sur cette page.</p>
  {/if}
</Sheet>

<style>
  .doc {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--field);
    color: var(--field-ink);
  }
  header {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) 44px;
    align-items: center;
    gap: 10px;
    padding: calc(var(--sat) + 8px) 14px 2px;
    flex-shrink: 0;
  }
  .title-btn {
    min-width: 0;
    text-align: center;
  }
  .name {
    display: block;
    font-size: 21px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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
    min-width: 0;
  }
  .pagebox {
    position: relative;
    overflow: hidden;
    transition: opacity 0.3s;
  }
  .pagebox.dim {
    opacity: 0.7;
  }
  .scanbar {
    position: absolute;
    left: 0;
    right: 0;
    height: 1px;
    background: #111;
    box-shadow: 0 0 18px 5px rgba(255, 255, 255, 0.95);
    animation: sweep 0.9s var(--ease) infinite alternate;
  }
  @keyframes sweep {
    from { top: 2%; }
    to { top: 97%; }
  }
  .redact {
    position: absolute;
    background: #000;
  }
  .sig {
    position: absolute;
    object-fit: contain;
  }
  .strip {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    padding: 4px 22px 12px;
    flex-shrink: 0;
  }
  .folio {
    font-size: 38px;
    line-height: 0.8;
  }
  .folio small {
    font-family: var(--font);
    font-size: 13px;
    font-weight: 450;
    letter-spacing: 0;
    color: var(--field-ink-2);
    margin-left: 3px;
  }
  .side-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--field-ink-2);
    padding-bottom: 1px;
  }
  .minimap {
    margin-left: auto;
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    justify-content: flex-end;
    max-width: 60%;
    padding-bottom: 2px;
  }
  .tile {
    width: 9px;
    height: 13px;
    border-radius: 1px;
    box-shadow: inset 0 0 0 1px var(--field-ink-2);
    transition: background-color 0.25s, box-shadow 0.25s;
  }
  .tile.on {
    background: var(--field-ink);
    box-shadow: none;
  }
  .deck {
    flex-shrink: 0;
  }
  .tools {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    padding: 4px 0 8px;
  }
  .tool {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 10px 0 8px;
    font-size: 11px;
    font-weight: 480;
    color: var(--deck-ink-2);
    border-radius: 18px;
    transition: transform 0.3s var(--ease-out), background-color 0.2s;
  }
  .tool :global(svg) {
    color: var(--deck-ink);
  }
  .tool:active {
    transform: scale(0.92);
    background: var(--deck-2);
    transition-duration: 0.06s;
  }
  .row2 {
    display: flex;
    gap: 6px;
  }
  .pages-key {
    height: 60px;
    padding: 0 20px;
    gap: 10px;
    font-size: 15.5px;
  }
  .send {
    flex: 1;
    height: 60px;
    font-size: 16px;
    font-weight: 560;
  }
  .row2 .key-deck:not(.pages-key) {
    height: 60px;
  }
  .filters {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    padding: 6px 4px 12px;
    scrollbar-width: none;
  }
  .filters::-webkit-scrollbar {
    display: none;
  }
  .fchip {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    font-weight: 480;
    color: var(--deck-ink-2);
    flex: 1 0 58px;
  }
  .fimg {
    width: 58px;
    height: 78px;
    border-radius: 2px;
    overflow: hidden;
    background: #2a2a29;
    outline: 1.5px solid transparent;
    outline-offset: 3px;
    transition: outline-color 0.25s, transform 0.35s var(--ease);
  }
  .fimg img,
  .fimg .skeleton {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .fchip.on {
    color: var(--deck-ink);
  }
  .fchip.on .fimg {
    outline-color: var(--deck-ink);
    transform: translateY(-3px);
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
    height: 36px;
    padding: 0 13px;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 480;
    box-shadow: inset 0 0 0 1px var(--rule-2);
    transition: background-color 0.2s, color 0.2s;
  }
  .chips button.on {
    background: var(--ink);
    color: var(--paper);
    box-shadow: none;
  }
  .ocr-wait {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    padding: 50px 0;
    text-align: center;
    font-size: 17px;
    font-weight: 600;
  }
  .ocr-wait small {
    font-weight: 420;
    font-size: 14px;
    color: var(--ink-3);
  }
  .feed {
    position: relative;
    width: 70px;
    height: 94px;
    background: #fff;
    border-radius: 2px;
    box-shadow: var(--sheet-shadow);
    overflow: hidden;
  }
  .feed span {
    position: absolute;
    left: 0;
    right: 0;
    height: 3px;
    background: #111;
    animation: sweep 1.1s var(--ease) infinite alternate;
  }
  .ocr-text {
    white-space: pre-wrap;
    font-family: var(--font);
    font-size: 16px;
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
  }
</style>
