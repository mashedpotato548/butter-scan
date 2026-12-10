<script lang="ts">
  import { fade, fly } from 'svelte/transition'
  import Icon from '../components/Icon.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import Sheet from '../components/Sheet.svelte'
  import Row from '../components/Row.svelte'
  import {
    app, nav, push, openDoc, toast, addPages, deleteDoc, mergeDocs, moveDoc, createFolder, renameFolder, deleteFolder,
  } from '../lib/state.svelte'
  import { plural } from '../lib/format'
  import { haptic } from '../lib/haptics'
  import { importImages, importPdf } from '../lib/importer'
  import type { Doc, Folder } from '../lib/types'

  let query = $state('')
  let folder = $state<string | null>(null)
  let selecting = $state(false)
  let selected = $state<string[]>([])
  let importOpen = $state(false)
  let moveOpen = $state(false)
  let folderSheet = $state<Folder | null>(null)
  let folderSheetOpen = $state(false)
  let newFolderOpen = $state(false)
  let folderName = $state('')
  let busy = $state<string | null>(null)
  let scrollY = $state(0)
  let searchEl: HTMLInputElement | undefined = $state()

  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

  const list = $derived.by(() => {
    const q = norm(query.trim())
    return app.docs.filter((d) => {
      if (folder && d.folderId !== folder) return false
      if (!q) return true
      return norm(d.name).includes(q) || norm(d.searchText ?? '').includes(q)
    })
  })

  const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
  const dayFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
  const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

  const groups = $derived.by(() => {
    const out: { label: string; docs: Doc[] }[] = []
    for (const d of list) {
      const label = monthFmt.format(d.updatedAt).replace(/^./, (c) => c.toUpperCase())
      const g = out[out.length - 1]
      if (g?.label === label) g.docs.push(d)
      else out.push({ label, docs: [d] })
    }
    return out
  })

  const latest = $derived(app.docs[0])
  const total = $derived(app.docs.length)
  const pageTotal = $derived(app.docs.reduce((s, d) => s + d.pageIds.length, 0))

  function when(ts: number) {
    const d = new Date(ts)
    const today = new Date()
    if (d.toDateString() === today.toDateString()) return timeFmt.format(d)
    const y = new Date(today); y.setDate(today.getDate() - 1)
    if (d.toDateString() === y.toDateString()) return 'Hier'
    return dayFmt.format(d).replace('.', '')
  }

  // ---- long press / selection ----------------------------------------------------
  let lpTimer: ReturnType<typeof setTimeout> | null = null
  let lpFired = false
  let lpStart = { x: 0, y: 0 }
  function pressStart(e: PointerEvent, d: Doc) {
    lpFired = false
    lpStart = { x: e.clientX, y: e.clientY }
    lpTimer = setTimeout(() => {
      lpFired = true
      haptic('medium')
      selecting = true
      if (!selected.includes(d.id)) selected = [...selected, d.id]
    }, 420)
  }
  function pressMove(e: PointerEvent) {
    if (lpTimer && Math.hypot(e.clientX - lpStart.x, e.clientY - lpStart.y) > 8) { clearTimeout(lpTimer); lpTimer = null }
  }
  function pressEnd() {
    if (lpTimer) clearTimeout(lpTimer)
    lpTimer = null
  }
  function tapDoc(d: Doc) {
    if (lpFired) { lpFired = false; return }
    if (selecting) {
      haptic()
      selected = selected.includes(d.id) ? selected.filter((x) => x !== d.id) : [...selected, d.id]
      if (!selected.length) selecting = false
      return
    }
    haptic()
    morphFrom = 'list'
    openDoc(d.id)
  }
  function endSelect() {
    selecting = false
    selected = []
  }

  async function doMerge() {
    const ds = selected.map((id) => app.docs.find((d) => d.id === id)!).filter(Boolean)
    if (ds.length < 2) return
    busy = 'Fusion des documents'
    try {
      const nd = await mergeDocs(ds)
      endSelect()
      haptic('success')
      push({ name: 'doc', id: nd.id })
    } finally { busy = null }
  }
  async function doDelete() {
    const n = selected.length
    if (!confirm(`Supprimer ${plural(n, 'document')} ? Cette action est définitive.`)) return
    for (const id of selected) {
      const d = app.docs.find((x) => x.id === id)
      if (d) await deleteDoc(d)
    }
    endSelect()
    toast(`${plural(n, 'document supprimé', 'documents supprimés')}`)
  }
  async function doMove(fid: string | null) {
    for (const id of selected) {
      const d = app.docs.find((x) => x.id === id)
      if (d) await moveDoc(d, fid)
    }
    moveOpen = false
    endSelect()
    toast('Classé')
  }

  // ---- import ----------------------------------------------------------------------
  let imgInput: HTMLInputElement
  let pdfInput: HTMLInputElement
  async function onImages(e: Event) {
    const files = [...((e.target as HTMLInputElement).files ?? [])]
    ;(e.target as HTMLInputElement).value = ''
    importOpen = false
    if (!files.length) return
    try {
      busy = 'Lecture des photos'
      const caps = await importImages(files, (i, n) => (busy = n > 1 ? `Photo ${i + 1} sur ${n}` : 'Lecture de la photo'))
      const d = await addPages(caps, {})
      if (folder) await moveDoc(d, folder)
      haptic('success')
      push({ name: 'doc', id: d.id })
    } catch (err) {
      toast('Import impossible')
      console.error(err)
    } finally { busy = null }
  }
  async function onPdf(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]
    ;(e.target as HTMLInputElement).value = ''
    importOpen = false
    if (!file) return
    try {
      busy = 'Ouverture du PDF'
      const caps = await importPdf(file, (i, n) => (busy = `Page ${i + 1} sur ${n}`))
      const d = await addPages(caps, { name: file.name.replace(/\.pdf$/i, '') })
      if (folder) await moveDoc(d, folder)
      haptic('success')
      push({ name: 'doc', id: d.id })
    } catch (err) {
      toast('Ce PDF n’a pas pu être ouvert')
      console.error(err)
    } finally { busy = null }
  }

  async function addFolder() {
    if (!folderName.trim()) return
    const f = await createFolder(folderName)
    newFolderOpen = false
    folderName = ''
    folder = f.id
  }

  let fpTimer: ReturnType<typeof setTimeout> | null = null
  function folderPress(f: Folder) {
    fpTimer = setTimeout(() => {
      haptic('medium')
      folderSheet = f
      folderName = f.name
      folderSheetOpen = true
      fpTimer = null
    }, 450)
  }
  function folderRelease() { if (fpTimer) clearTimeout(fpTimer); fpTimer = null }

  const count = (fid: string) => app.docs.filter((d) => d.folderId === fid).length
  /** where the open/close morph of the latest document starts and lands */
  let morphFrom = $state<'tray' | 'list'>('tray')
  const isTop = $derived(nav.stack[nav.stack.length - 1].name === 'library')
  // tray parallax: the sheet in the tray lifts away as the index scrolls up
  const lift = $derived(Math.min(1, scrollY / 260))
</script>

<div class="lib">
  <!-- compact bar that fades in once the tray has scrolled away -->
  <div class="mini" class:show={scrollY > 210}>
    <span class="title">Butter Scan</span>
    <span class="num mini-count">{total}</span>
  </div>

  <main class="scroll" onscroll={(e) => (scrollY = (e.currentTarget as HTMLElement).scrollTop)}>
    <section class="tray">
      <div class="top">
        <span class="mark display">Butter<br />Scan</span>
        <div class="tkeys">
          {#if selecting}
            <button class="pill" onclick={endSelect}>Annuler</button>
          {:else}
            {#if total}
              <button class="round quiet" aria-label="Sélectionner" onclick={() => { selecting = true; haptic() }}><Icon name="select" size={20} /></button>
            {/if}
            <button class="round quiet" aria-label="Réglages" onclick={() => push({ name: 'settings' })}><Icon name="settings" size={20} /></button>
          {/if}
        </div>
      </div>

      <div class="figure">
        {#if selecting}
          <span class="big display num" in:fade={{ duration: 200 }}>{selected.length}</span>
          <span class="cap">sélectionné{selected.length > 1 ? 's' : ''}<br /><button class="all" onclick={() => (selected = list.map((d) => d.id))}>Tout sélectionner</button></span>
        {:else}
          <span class="big display num">{total}</span>
          <span class="cap">{total > 1 ? 'documents' : 'document'}<br />{plural(pageTotal, 'page')}</span>
        {/if}
      </div>

      {#if latest && !selecting}
        <button
          class="lying sheet"
          class:id={latest.kind === 'idcard'}
          style:transform="translate3d(0, {lift * -40}px, 0) rotate({-3 + lift * 3}deg)"
          style:view-transition-name={nav.morph === latest.id && isTop && morphFrom === 'tray' ? 'doc-sheet' : undefined}
          onclick={() => { haptic(); morphFrom = 'tray'; openDoc(latest.id) }}
          aria-label="Ouvrir {latest.name}"
        >
          {#key app.rev}<BlobImg key={latest.coverKey} />{/key}
          <span class="label">
            <span class="ln">{latest.name}</span>
            <span class="lw">{when(latest.updatedAt)}</span>
          </span>
        </button>
      {:else if !latest && app.ready}
        <div class="ghost" in:fade>
          <span>Posez une feuille.<br />Le bouton jaune fait le reste.</span>
        </div>
      {/if}
    </section>

    {#if total}
      <section class="index">
        <label class="search">
          <Icon name="search" size={20} />
          <input bind:this={searchEl} type="search" placeholder="Chercher un mot, même dans le texte" bind:value={query} enterkeyhint="search" />
          {#if query}<button class="clear" aria-label="Effacer" onclick={() => (query = '')}><Icon name="close" size={14} stroke={2.2} /></button>{/if}
        </label>

        <nav class="folders">
          <button class:active={folder === null} onclick={() => { folder = null; haptic() }}>Tout<sup class="num">{total}</sup></button>
          {#each app.folders as f (f.id)}
            <button
              class:active={folder === f.id}
              onclick={() => { if (!folderSheetOpen) { folder = f.id; haptic() } }}
              onpointerdown={() => folderPress(f)}
              onpointerup={folderRelease}
              onpointerleave={folderRelease}
              oncontextmenu={(e) => e.preventDefault()}
            >{f.name}<sup class="num">{count(f.id)}</sup></button>
          {/each}
          <button class="add" onclick={() => { folderName = ''; newFolderOpen = true }} aria-label="Nouveau dossier"><Icon name="plus" size={16} stroke={2} /></button>
        </nav>

        {#if !list.length}
          <div class="none" in:fade>
            <p class="title">Rien ne correspond.</p>
            <p>La recherche lit aussi le texte de chaque page. Essayez un autre mot.</p>
          </div>
        {/if}

        {#each groups as g (g.label)}
          <div class="group">
            <h3 class="title"><span>{g.label}</span><span class="num gcount">{g.docs.length}</span></h3>
            {#each g.docs as d (d.id)}
              <button
                class="item"
                class:sel={selected.includes(d.id)}
                onpointerdown={(e) => pressStart(e, d)}
                onpointermove={pressMove}
                onpointerup={pressEnd}
                onpointercancel={pressEnd}
                onclick={() => tapDoc(d)}
                oncontextmenu={(e) => e.preventDefault()}
              >
                <span
                  class="thumb sheet"
                  class:id={d.kind === 'idcard'}
                  style:view-transition-name={nav.morph === d.id && isTop && (d.id !== latest?.id || morphFrom === 'list') ? 'doc-sheet' : undefined}
                >
                  {#key app.rev}<BlobImg key={d.coverKey} />{/key}
                  {#if d.pageIds.length > 1}<span class="under"></span>{/if}
                  {#if selecting}<span class="check" class:on={selected.includes(d.id)}><Icon name="check" size={14} stroke={2.4} /></span>{/if}
                </span>
                <span class="meta">
                  <span class="name">{d.name}</span>
                  <span class="sub">
                    {#if app.ocrBusy.has(d.id)}<span class="reading">Lecture du texte</span>
                    {:else}{d.folderId ? (app.folders.find((f) => f.id === d.folderId)?.name ?? '') : d.kind === 'idcard' ? 'Pièce d’identité' : 'Document'}{/if}
                  </span>
                </span>
                <span class="side">
                  <span class="num when">{when(d.updatedAt)}</span>
                  <span class="num pages">{d.pageIds.length} p.</span>
                </span>
              </button>
            {/each}
          </div>
        {/each}
        <div style="height: 150px"></div>
      </section>
    {/if}
  </main>

  {#if selecting}
    <div class="dock" in:fly={{ y: 60, duration: 420 }} out:fly={{ y: 60, duration: 260 }}>
      <div class="deck keys3">
        <button class="key key-deck" disabled={selected.length < 2} onclick={doMerge}><Icon name="merge" size={20} />Fusionner</button>
        <button class="key key-deck" disabled={!selected.length} onclick={() => (moveOpen = true)}><Icon name="folder" size={20} />Classer</button>
        <button class="key key-deck danger" disabled={!selected.length} onclick={doDelete}><Icon name="trash" size={20} /></button>
      </div>
    </div>
  {:else}
    <div class="dock" in:fly={{ y: 60, duration: 460 }}>
      <div class="deck main">
        <button class="key key-deck side-key" onclick={() => (importOpen = true)} aria-label="Importer">
          <Icon name="upload" size={22} />
        </button>
        <button class="key key-butter scan" onclick={() => { haptic('medium'); push({ name: 'camera', mode: 'doc' }) }}>
          <Icon name="viewfinder" size={24} stroke={2} />
          <span>Numériser</span>
        </button>
        <button class="key key-deck side-key" onclick={() => { haptic(); push({ name: 'camera', mode: 'id' }) }} aria-label="Pièce d'identité">
          <Icon name="id" size={22} />
        </button>
      </div>
    </div>
  {/if}
</div>

<input bind:this={imgInput} type="file" accept="image/*" multiple hidden onchange={onImages} />
<input bind:this={pdfInput} type="file" accept="application/pdf,.pdf" hidden onchange={onPdf} />

<Sheet bind:open={importOpen} title="Importer">
  <Row icon="image" label="Des photos" hint="Recadrées et nettoyées comme un scan" chevron onclick={() => imgInput.click()} />
  <Row icon="pdf" label="Un PDF" hint="Pour le signer, le masquer, le fusionner ou l’alléger" chevron onclick={() => pdfInput.click()} />
</Sheet>

<Sheet bind:open={moveOpen} title="Classer dans">
  <Row icon="grid" label="Aucun dossier" onclick={() => doMove(null)} />
  {#each app.folders as f (f.id)}
    <Row icon="folder" label={f.name} hint={plural(count(f.id), 'document')} onclick={() => doMove(f.id)} />
  {/each}
  <Row icon="plus" label="Nouveau dossier" onclick={() => { moveOpen = false; folderName = ''; newFolderOpen = true }} />
</Sheet>

<Sheet bind:open={newFolderOpen} title="Nouveau dossier">
  <form class="form" onsubmit={(e) => { e.preventDefault(); addFolder() }}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="field" placeholder="Impôts, Logement, Santé…" bind:value={folderName} autofocus />
    <button class="key key-ink" type="submit" disabled={!folderName.trim()}>Créer le dossier</button>
  </form>
</Sheet>

<Sheet bind:open={folderSheetOpen} title={folderSheet?.name ?? 'Dossier'}>
  <form class="form" onsubmit={async (e) => { e.preventDefault(); if (folderSheet) await renameFolder(folderSheet, folderName); folderSheetOpen = false }}>
    <input class="field" bind:value={folderName} />
    <button class="key key-ink" type="submit">Renommer</button>
    <button class="key key-line danger" type="button" onclick={async () => {
      if (folderSheet && confirm('Supprimer ce dossier ? Ses documents sont conservés.')) {
        await deleteFolder(folderSheet); folder = null; folderSheetOpen = false
      }
    }}>Supprimer le dossier</button>
  </form>
</Sheet>

{#if busy}
  <div class="busy" transition:fade={{ duration: 200 }}>
    <div class="feed"><span></span></div>
    <span class="title">{busy}</span>
  </div>
{/if}

<style>
  .lib {
    position: absolute;
    inset: 0;
    background: var(--paper);
  }
  main {
    position: absolute;
    inset: 0;
  }

  /* ---- tray ---- */
  .tray {
    position: relative;
    background: var(--field);
    color: var(--field-ink);
    padding: calc(var(--sat) + 14px) 20px 0;
    min-height: calc(var(--sat) + 360px);
    border-radius: 0 0 36px 36px;
    margin-bottom: 70px;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }
  .mark {
    font-size: 30px;
    line-height: 0.86;
  }
  .tkeys {
    display: flex;
    gap: 8px;
  }
  .pill {
    height: 44px;
    padding: 0 18px;
    border-radius: 22px;
    font-weight: 600;
    box-shadow: inset 0 0 0 1.5px currentColor;
  }
  .figure {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    margin-top: 34px;
    max-width: 52%;
  }
  .big {
    font-size: 128px;
    line-height: 0.74;
    letter-spacing: -0.04em;
  }
  .cap {
    font-size: 15px;
    line-height: 1.3;
    font-weight: 520;
    color: var(--field-ink-2);
    padding-bottom: 2px;
  }
  .all {
    text-decoration: underline;
    text-underline-offset: 3px;
    color: var(--field-ink);
    font-weight: 600;
    margin-top: 4px;
  }
  .lying {
    position: absolute;
    right: 22px;
    bottom: -52px;
    width: 43%;
    aspect-ratio: 1 / 1.414;
    overflow: hidden;
    transform-origin: 70% 100%;
    will-change: transform;
    text-align: left;
  }
  .lying.id :global(img) {
    object-fit: contain !important;
    background: #f1efe9;
  }
  .lying :global(img) {
    object-position: top;
  }
  .label {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 26px 10px 9px;
    background: linear-gradient(to top, rgba(255, 255, 255, 0.98) 55%, rgba(255, 255, 255, 0));
    color: #121110;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .ln {
    font-size: 12.5px;
    font-weight: 650;
    font-stretch: 85%;
    line-height: 1.2;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .lw {
    font-size: 11.5px;
    color: #6b675f;
  }
  .ghost {
    position: absolute;
    right: 22px;
    bottom: -52px;
    width: 43%;
    aspect-ratio: 1 / 1.414;
    border: 1.5px dashed color-mix(in srgb, var(--field-ink) 45%, transparent);
    border-radius: 2px;
    background: var(--paper);
    display: flex;
    align-items: flex-end;
    padding: 12px;
    font-size: 13px;
    line-height: 1.35;
    color: var(--ink-2);
    transform: rotate(-3deg);
  }

  /* ---- compact header ---- */
  .mini {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    padding: calc(var(--sat) + 10px) 20px 10px;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    background: var(--field);
    color: var(--field-ink);
    transform: translateY(-100%);
    transition: transform 0.4s var(--ease);
  }
  .mini.show {
    transform: none;
  }
  .mini .title {
    font-size: 20px;
  }
  .mini-count {
    font-size: 15px;
    font-weight: 600;
  }

  /* ---- index ---- */
  .index {
    padding: 0 20px;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 54px;
    padding: 0 16px;
    border-radius: 18px;
    background: var(--paper-2);
    color: var(--ink-3);
  }
  .search input {
    flex: 1;
    border: 0;
    outline: 0;
    background: none;
    font-size: 17px;
    color: var(--ink);
    min-width: 0;
    -webkit-appearance: none;
    appearance: none;
  }
  .search input::-webkit-search-cancel-button {
    display: none;
  }
  .search input::placeholder {
    color: var(--ink-3);
  }
  .clear {
    width: 24px;
    height: 24px;
    border-radius: 7px;
    display: grid;
    place-items: center;
    background: var(--ink-3);
    color: var(--paper);
  }
  .folders {
    display: flex;
    gap: 8px;
    margin: 14px -20px 6px;
    padding: 0 20px 4px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .folders::-webkit-scrollbar {
    display: none;
  }
  .folders button {
    height: 38px;
    padding: 0 14px;
    border-radius: 12px;
    font-size: 15px;
    font-weight: 560;
    white-space: nowrap;
    color: var(--ink);
    box-shadow: inset 0 0 0 1.5px var(--rule-2);
    transition: background-color 0.25s, color 0.25s, box-shadow 0.25s;
  }
  .folders button.active {
    background: var(--ink);
    color: var(--paper);
    box-shadow: none;
  }
  .folders sup {
    font-size: 11px;
    margin-left: 4px;
    opacity: 0.6;
    vertical-align: 6px;
  }
  .folders .add {
    width: 38px;
    padding: 0;
    display: grid;
    place-items: center;
    color: var(--ink-2);
  }
  .group h3 {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-size: 30px;
    margin: 30px 0 6px;
    padding-bottom: 10px;
    border-bottom: 2px solid var(--ink);
  }
  .gcount {
    font-size: 15px;
    font-weight: 600;
    font-stretch: 100%;
    color: var(--ink-3);
  }
  .item {
    width: 100%;
    display: grid;
    grid-template-columns: 50px minmax(0, 1fr) auto;
    align-items: center;
    gap: 16px;
    padding: 12px 0;
    text-align: left;
    border-bottom: 1px solid var(--rule);
    transition: background-color 0.25s, opacity 0.2s;
  }
  .item:active {
    opacity: 0.55;
  }
  .item.sel {
    background: color-mix(in srgb, var(--butter) 28%, transparent);
    box-shadow: -20px 0 0 color-mix(in srgb, var(--butter) 28%, transparent), 20px 0 0 color-mix(in srgb, var(--butter) 28%, transparent);
  }
  .thumb {
    position: relative;
    width: 50px;
    height: 66px;
    display: block;
  }
  .thumb :global(img),
  .thumb :global(.ph) {
    border-radius: 2px;
    object-position: top;
  }
  .thumb.id :global(img) {
    object-fit: contain !important;
    background: #f1efe9;
  }
  .under {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: #fff;
    border-radius: 2px;
    box-shadow: var(--sheet-shadow);
    transform: translate(4px, 4px);
  }
  .check {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(18, 17, 16, 0.25);
    color: transparent;
    transition: background-color 0.2s;
  }
  .check.on {
    background: rgba(18, 17, 16, 0.72);
    color: var(--butter);
  }
  .meta {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .name {
    font-size: 16.5px;
    font-weight: 560;
    line-height: 1.25;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .sub {
    font-size: 13.5px;
    color: var(--ink-3);
  }
  .reading {
    color: var(--ink);
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .reading::before {
    content: '';
    width: 7px;
    height: 7px;
    border-radius: 2px;
    background: var(--butter);
    animation: blink 1.2s ease-in-out infinite;
  }
  @keyframes blink {
    50% { opacity: 0.2; }
  }
  .side {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 3px;
  }
  .when {
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
  }
  .pages {
    font-size: 13px;
    color: var(--ink-3);
    white-space: nowrap;
  }
  .none {
    padding: 40px 0 0;
    color: var(--ink-3);
    font-size: 15px;
    line-height: 1.5;
  }
  .none .title {
    font-size: 26px;
    color: var(--ink);
    margin: 0 0 6px;
  }

  /* ---- deck ---- */
  .dock {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 6;
  }
  .main {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr) 64px;
    gap: 8px;
  }
  .side-key {
    height: 64px;
    padding: 0;
  }
  .scan {
    height: 64px;
    font-size: 18px;
    font-weight: 700;
    font-stretch: 85%;
  }
  .keys3 {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 64px;
    gap: 8px;
  }
  .keys3 .key {
    height: 60px;
    padding: 0 10px;
  }
  .danger {
    color: var(--signal);
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 8px 0 4px;
  }

  /* ---- busy: a sheet feeding through ---- */
  .busy {
    position: fixed;
    inset: 0;
    z-index: 150;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 22px;
    background: color-mix(in srgb, var(--field) 94%, transparent);
    color: var(--field-ink);
  }
  .busy .title {
    font-size: 24px;
  }
  .feed {
    position: relative;
    width: 84px;
    height: 112px;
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
    background: var(--ink);
    animation: scan 1.3s var(--ease) infinite alternate;
  }
  @keyframes scan {
    from { top: 6%; }
    to { top: 92%; }
  }
</style>
