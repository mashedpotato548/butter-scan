<script lang="ts">
  import { fade, fly } from 'svelte/transition'
  import { flip } from 'svelte/animate'
  import Icon from '../components/Icon.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import Sheet from '../components/Sheet.svelte'
  import Row from '../components/Row.svelte'
  import {
    app, push, toast, addPages, deleteDoc, mergeDocs, moveDoc, createFolder, renameFolder, deleteFolder,
  } from '../lib/state.svelte'
  import { relDate, plural } from '../lib/format'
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
  let scrolled = $state(false)

  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

  const list = $derived.by(() => {
    const q = norm(query.trim())
    return app.docs.filter((d) => {
      if (folder && d.folderId !== folder) return false
      if (!q) return true
      return norm(d.name).includes(q) || norm(d.searchText ?? '').includes(q)
    })
  })

  const today = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())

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
    push({ name: 'doc', id: d.id })
  }
  function endSelect() {
    selecting = false
    selected = []
  }

  async function doMerge() {
    const ds = selected.map((id) => app.docs.find((d) => d.id === id)!).filter(Boolean)
    if (ds.length < 2) return
    busy = 'Fusion…'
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
    toast('Déplacé')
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
      busy = 'Analyse des images…'
      const caps = await importImages(files, (i, n) => (busy = n > 1 ? `Image ${i + 1} sur ${n}…` : 'Analyse de l’image…'))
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
      busy = 'Ouverture du PDF…'
      const caps = await importPdf(file, (i, n) => (busy = `Page ${i + 1} sur ${n}…`))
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
</script>

<div class="lib">
  <header class:scrolled>
    <div class="bar">
      {#if selecting}
        <button class="link" onclick={endSelect}>Annuler</button>
        <span class="count" in:fade>{plural(selected.length, 'sélectionné')}</span>
        <button class="link" onclick={() => (selected = list.map((d) => d.id))}>Tout</button>
      {:else}
        <span class="eyebrow">{today}</span>
        <div class="actions">
          {#if app.docs.length}
            <button class="icon-btn" aria-label="Sélectionner" onclick={() => { selecting = true; haptic() }}><Icon name="select" size={22} /></button>
          {/if}
          <button class="icon-btn" aria-label="Réglages" onclick={() => push({ name: 'settings' })}><Icon name="settings" size={22} /></button>
        </div>
      {/if}
    </div>
  </header>

  <main class="scroll" onscroll={(e) => (scrolled = (e.currentTarget as HTMLElement).scrollTop > 8)}>
    <h1 class="serif">Documents</h1>

    <label class="search">
      <Icon name="search" size={18} />
      <input type="search" placeholder="Rechercher, même dans le texte" bind:value={query} enterkeyhint="search" />
      {#if query}<button class="clear" aria-label="Effacer" onclick={() => (query = '')}><Icon name="close" size={14} /></button>{/if}
    </label>

    <nav class="folders">
      <button class:active={folder === null} onclick={() => (folder = null)}>Tous</button>
      {#each app.folders as f (f.id)}
        <button
          class:active={folder === f.id}
          onclick={() => { if (!folderSheetOpen) folder = f.id }}
          onpointerdown={() => folderPress(f)}
          onpointerup={folderRelease}
          onpointerleave={folderRelease}
          oncontextmenu={(e) => e.preventDefault()}
        >{f.name}</button>
      {/each}
      <button class="add" onclick={() => { folderName = ''; newFolderOpen = true }} aria-label="Nouveau dossier"><Icon name="plus" size={16} /></button>
    </nav>

    {#if !app.ready}
      <div class="grid">
        {#each [0, 1, 2, 3] as i (i)}<div class="card"><div class="paper skeleton"></div></div>{/each}
      </div>
    {:else if list.length === 0}
      <div class="empty" in:fade={{ duration: 400 }}>
        {#if query}
          <p class="serif big">Aucun résultat.</p>
          <p class="sub">Essayez un autre mot : la recherche lit aussi le texte de vos scans.</p>
        {:else}
          <div class="frame"><span></span><span></span><span></span><span></span></div>
          <p class="serif big">Rien ici, <em>pour l’instant.</em></p>
          <p class="sub">Touchez le bouton ci-dessous pour numériser votre premier document.</p>
        {/if}
      </div>
    {:else}
      <div class="grid">
        {#each list as d (d.id)}
          <button
            class="card"
            class:sel={selected.includes(d.id)}
            class:selecting
            animate:flip={{ duration: 380 }}
            in:fly={{ y: 14, duration: 420 }}
            onpointerdown={(e) => pressStart(e, d)}
            onpointermove={pressMove}
            onpointerup={pressEnd}
            onpointercancel={pressEnd}
            onclick={() => tapDoc(d)}
            oncontextmenu={(e) => e.preventDefault()}
          >
            <div class="paper" class:id={d.kind === 'idcard'}>
              {#key app.rev}<BlobImg key={d.coverKey} />{/key}
              {#if d.pageIds.length > 1}<span class="stack-mark"></span>{/if}
              {#if selecting}<span class="check" class:on={selected.includes(d.id)}><Icon name="check" size={14} stroke={2} /></span>{/if}
              {#if app.ocrBusy.has(d.id)}<span class="ocr" title="Lecture du texte"></span>{/if}
            </div>
            <span class="name">{d.name}</span>
            <span class="meta">{relDate(d.updatedAt)} · {plural(d.pageIds.length, 'page')}</span>
          </button>
        {/each}
      </div>
    {/if}
    <div style="height: 150px"></div>
  </main>

  {#if selecting}
    <div class="selbar" in:fly={{ y: 40, duration: 380 }} out:fly={{ y: 40, duration: 240 }}>
      <button disabled={selected.length < 2} onclick={doMerge}><Icon name="merge" /><span>Fusionner</span></button>
      <button disabled={!selected.length} onclick={() => (moveOpen = true)}><Icon name="folder" /><span>Déplacer</span></button>
      <button class="danger" disabled={!selected.length} onclick={doDelete}><Icon name="trash" /><span>Supprimer</span></button>
    </div>
  {:else}
    <div class="dock" in:fly={{ y: 40, duration: 420 }}>
      <button class="side press" onclick={() => (importOpen = true)} aria-label="Importer">
        <Icon name="upload" size={22} /><span>Importer</span>
      </button>
      <button class="shutter press" onclick={() => { haptic(); push({ name: 'camera', mode: 'doc' }) }} aria-label="Numériser">
        <span class="ring"></span>
        <span class="core"></span>
      </button>
      <button class="side press" onclick={() => { haptic(); push({ name: 'camera', mode: 'id' }) }} aria-label="Pièce d'identité">
        <Icon name="id" size={22} /><span>Identité</span>
      </button>
    </div>
  {/if}
</div>

<input bind:this={imgInput} type="file" accept="image/*" multiple hidden onchange={onImages} />
<input bind:this={pdfInput} type="file" accept="application/pdf,.pdf" hidden onchange={onPdf} />

<Sheet bind:open={importOpen} title="Importer">
  <Row icon="image" label="Photos" hint="Recadrage et effet scanner automatiques" chevron onclick={() => imgInput.click()} />
  <Row icon="pdf" label="Fichier PDF" hint="Pour signer, masquer, fusionner ou compresser" chevron onclick={() => pdfInput.click()} />
</Sheet>

<Sheet bind:open={moveOpen} title="Déplacer vers">
  <Row icon="grid" label="Aucun dossier" onclick={() => doMove(null)} />
  {#each app.folders as f (f.id)}
    <Row icon="folder" label={f.name} onclick={() => doMove(f.id)} />
  {/each}
  <Row icon="plus" label="Nouveau dossier" onclick={() => { moveOpen = false; folderName = ''; newFolderOpen = true }} />
</Sheet>

<Sheet bind:open={newFolderOpen} title="Nouveau dossier">
  <form class="form" onsubmit={(e) => { e.preventDefault(); addFolder() }}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="field" placeholder="Nom du dossier" bind:value={folderName} autofocus />
    <button class="btn btn-primary" type="submit" disabled={!folderName.trim()}>Créer</button>
  </form>
</Sheet>

<Sheet bind:open={folderSheetOpen} title="Dossier">
  <form class="form" onsubmit={async (e) => { e.preventDefault(); if (folderSheet) await renameFolder(folderSheet, folderName); folderSheetOpen = false }}>
    <input class="field" bind:value={folderName} />
    <button class="btn btn-primary" type="submit">Renommer</button>
    <button class="btn btn-ghost danger" type="button" onclick={async () => {
      if (folderSheet && confirm('Supprimer ce dossier ? Les documents seront conservés.')) {
        await deleteFolder(folderSheet); folder = null; folderSheetOpen = false
      }
    }}>Supprimer le dossier</button>
  </form>
</Sheet>

{#if busy}
  <div class="busy" transition:fade={{ duration: 200 }}>
    <div class="spinner"></div>
    <span>{busy}</span>
  </div>
{/if}

<style>
  .lib {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
  }
  header {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    padding-top: var(--sat);
    background: color-mix(in srgb, var(--bg) 82%, transparent);
    backdrop-filter: saturate(1.4) blur(20px);
    -webkit-backdrop-filter: saturate(1.4) blur(20px);
    border-bottom: 1px solid transparent;
    transition: border-color 0.3s;
  }
  header.scrolled {
    border-bottom-color: var(--line);
  }
  .bar {
    height: 52px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px 0 24px;
  }
  .actions {
    display: flex;
  }
  .link {
    font-size: 15.5px;
    padding: 10px 12px 10px 0;
    color: var(--ink);
  }
  .link:last-child {
    padding: 10px 12px;
  }
  .count {
    font-size: 15px;
    font-weight: 500;
  }
  main {
    flex: 1;
    padding: calc(var(--sat) + 52px) 24px 0;
  }
  h1 {
    font-size: 52px;
    line-height: 1;
    margin: 10px 0 22px;
    letter-spacing: -0.02em;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 14px;
    border-radius: 14px;
    background: var(--bg-2);
    color: var(--ink-3);
  }
  .search input {
    flex: 1;
    border: 0;
    outline: 0;
    background: none;
    font-size: 15.5px;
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
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--line-2);
    color: var(--surface);
  }
  .folders {
    display: flex;
    gap: 22px;
    margin: 22px -24px 26px;
    padding: 0 24px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .folders::-webkit-scrollbar {
    display: none;
  }
  .folders button {
    position: relative;
    font-size: 15px;
    color: var(--ink-3);
    padding: 6px 0;
    white-space: nowrap;
    transition: color 0.25s;
  }
  .folders button.active {
    color: var(--ink);
  }
  .folders button.active::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1.5px;
    background: var(--accent);
    border-radius: 1px;
  }
  .folders .add {
    color: var(--ink-3);
    display: grid;
    place-items: center;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 30px 18px;
  }
  .card {
    display: flex;
    flex-direction: column;
    text-align: left;
    gap: 4px;
    min-width: 0;
    transition: transform 0.4s var(--ease-out);
  }
  .card:active {
    transform: scale(0.97);
    transition-duration: 0.1s;
  }
  .paper {
    position: relative;
    aspect-ratio: 1 / 1.3;
    border-radius: 6px;
    overflow: visible;
    background: var(--surface-2);
    box-shadow: var(--shadow-paper);
    margin-bottom: 10px;
    transition: transform 0.35s var(--ease), box-shadow 0.3s;
  }
  .paper :global(img),
  .paper :global(.ph) {
    border-radius: 6px;
    object-position: top;
  }
  .paper.id :global(img) {
    object-fit: contain !important;
    background: var(--bg-2);
  }
  .stack-mark {
    position: absolute;
    inset: 0;
    border-radius: 6px;
    z-index: -1;
    background: var(--surface-2);
    box-shadow: var(--shadow-paper);
    transform: translate(5px, 5px);
  }
  .card.selecting .paper {
    transform: scale(0.94);
  }
  .card.sel .paper {
    box-shadow: 0 0 0 2px var(--accent), var(--shadow-paper);
  }
  .check {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1.5px solid #fff;
    background: rgba(0, 0, 0, 0.18);
    color: transparent;
    transition: all 0.25s var(--ease);
  }
  .check.on {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  .ocr {
    position: absolute;
    bottom: 8px;
    right: 8px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes pulse {
    50% { opacity: 0.25; }
  }
  .name {
    font-size: 14.5px;
    font-weight: 500;
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .meta {
    font-size: 12.5px;
    color: var(--ink-3);
  }
  .empty {
    text-align: center;
    padding: 9vh 16px 0;
  }
  .empty .big {
    font-size: 30px;
    margin: 28px 0 10px;
  }
  .empty em {
    color: var(--accent);
  }
  .empty .sub {
    color: var(--ink-3);
    font-size: 14.5px;
    line-height: 1.5;
    max-width: 280px;
    margin: 0 auto;
  }
  .frame {
    position: relative;
    width: 92px;
    height: 120px;
    margin: 0 auto;
  }
  .frame span {
    position: absolute;
    width: 22px;
    height: 22px;
    border-color: var(--accent);
    border-style: solid;
    border-width: 0;
  }
  .frame span:nth-child(1) { top: 0; left: 0; border-top-width: 1.5px; border-left-width: 1.5px; }
  .frame span:nth-child(2) { top: 0; right: 0; border-top-width: 1.5px; border-right-width: 1.5px; }
  .frame span:nth-child(3) { bottom: 0; right: 0; border-bottom-width: 1.5px; border-right-width: 1.5px; }
  .frame span:nth-child(4) { bottom: 0; left: 0; border-bottom-width: 1.5px; border-left-width: 1.5px; }
  .frame::after {
    content: '';
    position: absolute;
    left: 10px;
    right: 10px;
    height: 1px;
    background: var(--accent);
    top: 50%;
    animation: scanline 2.8s var(--ease) infinite;
    opacity: 0.8;
  }
  @keyframes scanline {
    0%, 100% { transform: translateY(-46px); opacity: 0; }
    15%, 85% { opacity: 0.8; }
    50% { transform: translateY(46px); }
  }
  .dock {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 18px 28px calc(var(--sab) + 18px);
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    background: linear-gradient(to top, var(--bg) 55%, color-mix(in srgb, var(--bg) 0%, transparent));
  }
  .side {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    letter-spacing: 0.04em;
    color: var(--ink-2);
    justify-self: center;
  }
  .shutter {
    position: relative;
    width: 78px;
    height: 78px;
    display: grid;
    place-items: center;
  }
  .shutter .ring {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 1.5px solid var(--ink);
    opacity: 0.9;
  }
  .shutter .core {
    width: 62px;
    height: 62px;
    border-radius: 50%;
    background: var(--ink);
    box-shadow: var(--shadow-float);
  }
  .selbar {
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: calc(var(--sab) + 14px);
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    background: var(--surface-2);
    border-radius: 22px;
    box-shadow: var(--shadow-float);
    padding: 8px;
  }
  .selbar button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 8px 0;
    font-size: 12px;
    color: var(--ink);
    border-radius: 14px;
  }
  .selbar button:active {
    background: var(--line);
  }
  .selbar button:disabled {
    opacity: 0.3;
  }
  .selbar .danger {
    color: var(--danger);
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 8px 0 4px;
  }
  :global(.field) {
    height: 52px;
    border-radius: 14px;
    border: 0;
    outline: 0;
    padding: 0 16px;
    font-size: 16px;
    background: var(--bg-2);
    color: var(--ink);
  }
  .danger {
    color: var(--danger);
  }
  .busy {
    position: fixed;
    inset: 0;
    z-index: 150;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    background: color-mix(in srgb, var(--bg) 80%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    font-size: 15px;
    color: var(--ink-2);
  }
</style>
