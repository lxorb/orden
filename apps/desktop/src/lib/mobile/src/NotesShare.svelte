<script lang="ts">
  import { retried, Unloaded } from '../../ui-kit/src/api'
  import { onDestroy } from 'svelte'
  import type { Entry, Shared } from '@orden/contracts'
  import { FileMark, fileMark, SpaceMark } from '../../marks/src/api'
  import { invoke, log, rowName, samePath } from '../../platform/src/api'
  import { canWriteAt } from '../../sharing/src/api'
  import {
    countOf,
    isNote,
    keepShared,
    lastShared,
    pictureUrl,
    placeFor,
    previewOf,
    type SharePlace,
    type ShareSpace,
    spaceFor,
    shareSheet,
  } from '../../share-sheet/src/api'
  import { folderNote, withoutPictureFolders } from '../../tree/src/api'
  import { workspace } from '../../workspace/src/api'
  import type { Landed, NotesChoice } from './share-notes'

  const {
    shared,
    bytes,
    land,
    onlanded,
  }: {
    shared: Shared
    bytes: ReadonlyMap<number, Uint8Array>
    land: (chosen: NotesChoice) => Promise<string | null>
    onlanded: (landed: Landed | null) => void
  } = $props()
  const APP = 'notes'
  const TOP = 'Top of space'
  // svelte-ignore state_referenced_locally
  const preview = previewOf(shared)
  // svelte-ignore state_referenced_locally
  const count = shared.items.length > 1 ? countOf(shared) : ''
  // svelte-ignore state_referenced_locally
  const thumb = pictureUrl(shared, bytes)
  onDestroy(() => thumb && URL.revokeObjectURL(thumb))
  const last = lastShared(APP)
  const spaces = workspace.shownSpaces.filter((one) => canWriteAt(one.root))
  let open = $state(true)
  let busy = $state(false)
  let trouble = $state('')
  // svelte-ignore state_referenced_locally
  const named = shared.items.length === 1 || !shared.items.every(isNote)
  // svelte-ignore state_referenced_locally
  let title = $state<string | null>(named ? shared.title : null)
  let picked = $state<string | null>(null)
  let picks = $state<Record<string, string>>({})
  let trees = $state.raw<Record<string, Entry | null>>({})
  const space = $derived(spaceFor(spaces, picked, last.space, workspace.activeSpaceId))
  const here = $derived(spaces.find((one) => one.id === space) ?? null)
  $effect(() => {
    const one = here
    if (!one || one.id in trees) return
    if (one.id === workspace.activeSpaceId && workspace.shownTree) {
      trees = { ...trees, [one.id]: workspace.shownTree }
      return
    }
    void invoke<Entry>('read_tree', { root: one.root, options: workspace.treeOptions })
      .catch(() => null)
      .then((tree) => (trees = { ...trees, [one.id]: tree && withoutPictureFolders(tree) }))
  })
  function foldersOf(entry: Entry): SharePlace[] {
    return entry.children
      .filter((one) => one.is_dir && !one.name.startsWith('.') && canWriteAt(one.path))
      .map((one) => {
        const own = folderNote(one)
        return {
          id: one.path,
          label: own ? rowName(own.name, false) : rowName(one.name, true),
          mark: own?.path ?? one.path,
          children: foldersOf(one),
        }
      })
  }
  const tree = $derived(here ? trees[here.id] : undefined)
  const places = $derived<SharePlace[]>(here ? [{ id: here.root, label: TOP }, ...(tree ? foldersOf(tree) : [])] : [])
  const place = $derived(space === null ? null : placeFor(places, picks[space] ?? last.places[space]))
  function marked(one: SharePlace): string | null {
    if (!one.mark) return null
    const name = one.mark.split('/').pop() ?? ''
    return name.toLowerCase().endsWith('.md') ? one.mark : null
  }
  function done(landed: Landed | null) {
    open = false
    onlanded(landed)
  }
  function labelOf(list: readonly SharePlace[], id: string): string | null {
    for (const one of list) {
      if (one.id === id) return one.label
      const below = one.children ? labelOf(one.children, id) : null
      if (below) return below
    }
    return null
  }
  async function save() {
    if (!here || place === null || busy) return
    const at = here
    const top = samePath(place, at.root)
    const into = top ? '' : place.slice(at.root.length).replace(/\\/g, '/').replace(/^\/+/, '')
    const where = top ? at.name : (labelOf(places, place) ?? at.name)
    const chosen = place
    busy = true
    trouble = ''
    try {
      const path = await land({ root: at.root, into, title: (title ?? '').trim() || shared.title })
      keepShared(APP, at.id, chosen)
      done({ path, where })
    } catch (error) {
      log('error', `shared: ${error instanceof Error ? error.message : String(error)}`)
      trouble = `It could not be saved in ${where}. Choose another place.`
    } finally {
      busy = false
    }
  }
  const sheet = retried(shareSheet)
</script>

{#snippet badge(id: string)}
  {@const found = spaces.find((one) => one.id === id)}
  {#if found}<span class="space"><SpaceMark id={found.id} name={found.name} /></span>{/if}
{/snippet}

{#await sheet() then { default: ShareSheet }}
  <ShareSheet
    {open}
    heading="Save to Orden Notes"
    {preview}
    {count}
    {thumb}
    {title}
    ontitle={(typed: string) => (title = typed)}
    spaces={spaces.map((one) => ({ id: one.id, name: one.name }))}
    {space}
    onspace={(id: string) => (picked = id)}
    placesLabel="Folder"
    {places}
    {place}
    onplace={(id: string) => space !== null && (picks = { ...picks, [space]: id })}
    {busy}
    {trouble}
    onsave={() => void save()}
    oncancel={() => done(null)}
  >
    {#snippet spaceMark(one: ShareSpace)}{@render badge(one.id)}{/snippet}
    {#snippet placeMark(one: SharePlace)}
      {#if one.label === TOP && here && samePath(one.id, here.root)}
        {@render badge(here.id)}
      {:else}
        {@const own = marked(one)}
        <FileMark mark={own ? fileMark(own) : 'file'} path={one.mark ?? one.id} />
      {/if}
    {/snippet}
  </ShareSheet>
{:catch}
  <Unloaded />
{/await}

<style>
  .space {
    display: grid;
    place-items: center;
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
</style>
