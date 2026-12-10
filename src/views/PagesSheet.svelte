<script lang="ts">
  import { flip } from 'svelte/animate'
  import Sheet from '../components/Sheet.svelte'
  import BlobImg from '../components/BlobImg.svelte'
  import Icon from '../components/Icon.svelte'
  import { app, push, reorderPages, deletePages, extractPages, pop, toast } from '../lib/state.svelte'
  import { pages as pagesDb } from '../lib/db'
  import { haptic } from '../lib/haptics'
  import type { Doc, Page } from '../lib/types'

  let { open = $bindable(false), doc, onpick }: { open?: boolean; doc: Doc; onpick: (i: number) => void } = $props()

  let pages = $state<Page[]>([])
  let selecting = $state(false)
  let selected = $state<string[]>([])
  let grid: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open) { selecting = false; selected = []; return }
    void app.rev
    void doc.pageIds.join()
    pagesDb.ofDoc(doc).then((p) => (pages = p))
  })

  // ---- drag to reorder (long press) ----------------------------------------------
  let dragId = $state<string | null>(null)
  let dragPos = $state({ x: 0, y: 0 })
  let timer: ReturnType<typeof setTimeout> | null = null
  let start = { x: 0, y: 0 }
  let offset = { x: 0, y: 0 }
  let moved = false

  function down(e: PointerEvent, p: Page) {
    if (selecting) return
    start = { x: e.clientX, y: e.clientY }
    moved = false
    const el = e.currentTarget as HTMLElement
    const r = el.getBoundingClientRect()
    offset = { x: e.clientX - r.left, y: e.clientY - r.top }
    el.setPointerCapture(e.pointerId)
    timer = setTimeout(() => {
      haptic('medium')
      dragId = p.id
      dragPos = { x: e.clientX - offset.x, y: e.clientY - offset.y }
    }, 300)
  }
  function move(e: PointerEvent) {
    if (!dragId) {
      if (timer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) { clearTimeout(timer); timer = null; moved = true }
      return
    }
    e.preventDefault()
    dragPos = { x: e.clientX - offset.x, y: e.clientY - offset.y }
    // find the cell under the pointer
    const cells = [...(grid?.querySelectorAll<HTMLElement>('[data-id]') ?? [])]
    for (const c of cells) {
      const r = c.getBoundingClientRect()
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        const to = pages.findIndex((p) => p.id === c.dataset.id)
        const from = pages.findIndex((p) => p.id === dragId)
        if (to >= 0 && from >= 0 && to !== from) {
          const next = [...pages]
          const [m] = next.splice(from, 1)
          next.splice(to, 0, m)
          pages = next
          haptic()
        }
        break
      }
    }
  }
  async function up(p: Page, i: number) {
    if (timer) { clearTimeout(timer); timer = null }
    if (dragId) {
      dragId = null
      const ids = pages.map((x) => x.id)
      if (ids.join() !== doc.pageIds.join()) await reorderPages(doc, ids)
      return
    }
    if (moved) return
    if (selecting) {
      haptic()
      selected = selected.includes(p.id) ? selected.filter((x) => x !== p.id) : [...selected, p.id]
    } else onpick(i)
  }

  async function del() {
    if (!selected.length) return
    if (!confirm(`Supprimer ${selected.length > 1 ? `${selected.length} pages` : 'cette page'} ?`)) return
    const d = await deletePages(doc, selected)
    selected = []
    selecting = false
    if (!d) { open = false; pop(); toast('Document supprimé') }
  }

  async function extract() {
    if (!selected.length) return
    const nd = await extractPages(doc, selected)
    selected = []
    selecting = false
    open = false
    haptic('success')
    toast('Nouveau document créé')
    push({ name: 'doc', id: nd.id })
  }

  // iOS: block native scrolling while a page is being dragged
  $effect(() => {
    const g = grid
    if (!g) return
    const stopScroll = (e: TouchEvent) => { if (dragId) e.preventDefault() }
    g.addEventListener('touchmove', stopScroll, { passive: false })
    return () => g.removeEventListener('touchmove', stopScroll)
  })

  const dragged = $derived(pages.find((p) => p.id === dragId))
</script>

<Sheet bind:open title="Pages" tall>
  <div class="bar">
    <span class="hint">{selecting ? `${selected.length} sélectionnée${selected.length > 1 ? 's' : ''}` : 'Maintenez pour réorganiser'}</span>
    <button class="link" onclick={() => { selecting = !selecting; selected = [] }}>{selecting ? 'Annuler' : 'Sélectionner'}</button>
  </div>
  <div class="grid" bind:this={grid}>
    {#each pages as p, i (p.id)}
      <button
        class="cell"
        data-id={p.id}
        class:ghost={dragId === p.id}
        class:sel={selected.includes(p.id)}
        animate:flip={{ duration: 300 }}
        onpointerdown={(e) => down(e, p)}
        onpointermove={move}
        onpointerup={() => up(p, i)}
        onpointercancel={() => { if (timer) clearTimeout(timer); dragId = null }}
        oncontextmenu={(e) => e.preventDefault()}
      >
        <span class="thumb"><BlobImg key={p.thumbKey} fit="contain" /></span>
        <span class="num">{i + 1}</span>
        {#if selecting}<span class="check" class:on={selected.includes(p.id)}><Icon name="check" size={13} stroke={2} /></span>{/if}
      </button>
    {/each}
    {#if !selecting}
      <button class="cell add" onclick={() => { open = false; push({ name: 'camera', mode: 'doc', appendTo: doc.id }) }}>
        <span class="thumb"><Icon name="plus" size={28} /></span>
        <span class="num">Ajouter</span>
      </button>
    {/if}
  </div>
  {#if selecting}
    <div class="acts">
      <button class="key key-line" disabled={!selected.length} onclick={extract}>Extraire en PDF</button>
      <button class="key key-line danger" disabled={!selected.length} onclick={del}>Supprimer</button>
    </div>
  {/if}
</Sheet>

{#if dragged}
  <div class="drag" style:transform="translate3d({dragPos.x}px, {dragPos.y}px, 0)">
    <BlobImg key={dragged.thumbKey} fit="contain" />
  </div>
{/if}

<style>
  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 14px;
  }
  .hint {
    font-size: 13px;
    color: var(--ink-3);
  }
  .link {
    height: 36px;
    padding: 0 14px;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
    background: var(--paper-2);
    color: var(--ink);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 18px 14px;
    padding-bottom: 20px;
  }
  .cell {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    touch-action: pan-y;
  }
  .thumb {
    width: 100%;
    aspect-ratio: 1 / 1.3;
    display: grid;
    place-items: center;
    background: #fff;
    box-shadow: var(--sheet-shadow);
    border-radius: 3px;
    overflow: hidden;
    transition: transform 0.3s var(--ease), opacity 0.2s, box-shadow 0.2s;
  }
  .cell.sel .thumb {
    box-shadow: 0 0 0 1.5px var(--ink);
    transform: scale(0.94);
  }
  .cell.ghost .thumb {
    opacity: 0.25;
  }
  .add .thumb {
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--rule-2);
    color: var(--ink-2);
  }
  .num {
    align-self: flex-start;
    font-family: var(--display);
    font-size: 22px;
    line-height: 1;
    font-weight: 400;
    color: var(--ink);
  }
  .add .num {
    font-family: var(--font);
    font-size: 13px;
    color: var(--ink-2);
    padding-top: 4px;
  }
  .check {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1px solid rgba(0, 0, 0, 0.3);
    background: rgba(255, 255, 255, 0.85);
    color: transparent;
  }
  .check.on {
    background: #111;
    color: #fff;
    border-color: #111;
  }
  .acts {
    position: sticky;
    bottom: 0;
    display: flex;
    gap: 10px;
    padding: 10px 0 4px;
    background: var(--paper);
  }
  .acts .key {
    flex: 1;
  }
  .danger {
    color: var(--signal);
    box-shadow: inset 0 0 0 1px var(--signal);
  }
  .drag {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 300;
    width: 96px;
    aspect-ratio: 1 / 1.3;
    background: #fff;
    border-radius: 3px;
    overflow: hidden;
    box-shadow: 0 24px 44px rgba(0, 0, 0, 0.3);
    pointer-events: none;
    scale: 1.08;
    rotate: -3deg;
  }
</style>
