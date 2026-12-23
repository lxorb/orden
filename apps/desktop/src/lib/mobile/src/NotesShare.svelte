<script lang="ts">
  import type { Entry, Shared } from '@orden/contracts'
  import { FileMark, fileMark, SpaceMark } from '../../marks/src/api'
  import { invoke, rowName, samePath } from '../../platform/src/api'
  import { type Asking, isNote, type SharePlace, type ShareSpace } from '../../share-sheet/src/api'
  import { canWriteAt } from '../../sharing/src/api'
  import { folderNote, withoutPictureFolders } from '../../tree/src/api'
  import { workspace } from '../../workspace/src/api'
  import type { Landed, Land } from './share-notes'

  const {
    shared,
    bytes,
    land,
    Sheet,
    onanswer,
  }: { shared: Shared; bytes: ReadonlyMap<number, Uint8Array>; land: Land } & Asking<Landed> = $props()
  const TOP = 'Top of space'
  const spaces = workspace.shownSpaces.filter((one) => canWriteAt(one.root))
  const named = $derived(shared.items.length === 1 || !shared.items.every(isNote))
  let trees = $state.raw<Record<string, Entry | null>>({})
  const rootOf = (space: string | null) => spaces.find((one) => one.id === space)?.root
  function read(space: string) {
    const root = rootOf(space)
    if (space in trees || root === undefined) return
    if (space === workspace.activeSpaceId && workspace.shownTree) {
      trees = { ...trees, [space]: workspace.shownTree }
      return
    }
    void invoke<Entry>('read_tree', { root, options: workspace.treeOptions })
      .catch(() => null)
      .then((tree) => (trees = { ...trees, [space]: tree && withoutPictureFolders(tree) }))
  }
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
  function placesOf(space: string | null): SharePlace[] {
    const root = rootOf(space)
    const tree = space === null ? undefined : trees[space]
    return root === undefined ? [] : [{ id: root, label: TOP }, ...(tree ? foldersOf(tree) : [])]
  }
  const spaceAt = (place: SharePlace) => (place.mark ? undefined : spaces.find((one) => samePath(one.root, place.id)))
  const whereOf = (place: SharePlace) => spaceAt(place)?.name ?? place.label
  function marked(one: SharePlace): string | null {
    if (!one.mark) return null
    const name = one.mark.split('/').pop() ?? ''
    return name.toLowerCase().endsWith('.md') ? one.mark : null
  }
  async function save(title: string, place: SharePlace, space: string | null) {
    const root = rootOf(space)
    if (root === undefined) throw new Error('the space is gone')
    const into = spaceAt(place) ? '' : place.id.slice(root.length).replace(/\\/g, '/').replace(/^\/+/, '')
    return { path: await land({ root, into, title: title || shared.title }), where: whereOf(place) }
  }
</script>

{#snippet badge(one: ShareSpace)}<SpaceMark id={one.id} name={one.name} />{/snippet}

<Sheet
  app="notes"
  heading="Save to Orden Notes"
  arrived={shared}
  {bytes}
  words={named ? shared.title : null}
  {spaces}
  here={workspace.activeSpaceId}
  onspace={read}
  spaceMark={badge}
  placesLabel="Folder"
  {placesOf}
  {save}
  failed={(place: SharePlace) => `It could not be saved in ${whereOf(place)}. Choose another place.`}
  {onanswer}
>
  {#snippet placeMark(one: SharePlace)}
    {@const top = spaceAt(one)}
    {#if top}
      <span class="space">{@render badge(top)}</span>
    {:else}
      {@const own = marked(one)}
      <FileMark mark={own ? fileMark(own) : 'file'} path={one.mark ?? one.id} />
    {/if}
  {/snippet}
</Sheet>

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
