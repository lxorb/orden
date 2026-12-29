<script lang="ts">
  import { localNumber } from '../../platform/src/api'
  import { frontTakes, tabKeys } from '../../ui-kit/src/api'
  import { onMount, untrack } from 'svelte'
  import { shortcuts } from '../../shortcuts/src/api'
  import { fileClipboard, workspace } from '../../workspace/src/api'
  import { readableSize } from '../../accounts/src/api'
  import type { Tab } from '../../documents/src/api'
  import { newFolder, paste, removeForGood, takesChanges, trash } from './changes'
  import { jobs } from './jobs.svelte'
  import ExplorerBar from './ExplorerBar.svelte'
  import ExplorerColumn from './ExplorerColumn.svelte'
  import { folderName, parentOf } from './crumbs'
  import ExplorerList from './ExplorerList.svelte'
  import ExplorerLook from './ExplorerLook.svelte'
  import ExplorerPlaces from './ExplorerPlaces.svelte'
  import ExplorerPreview from './ExplorerPreview.svelte'
  import ExplorerRenameMany from './ExplorerRenameMany.svelte'
  import { explorerPrefs } from './prefs.svelte'
  import { viewOf } from './view.svelte'

  const { tab: shown, focused = false }: { tab: Tab; focused?: boolean } = $props()
  const tab = untrack(() => shown)
  const view = viewOf(tab)
  const above = $derived(view.folder && !view.search ? parentOf(view.folder) : null)
  const inside = $derived.by(() => {
    const cursor = view.picked.cursor
    const entry = cursor === null ? null : view.rows.find((one) => one.name === cursor)
    return entry?.folder ? view.pathOf(entry.name) : null
  })
  let typing = $state(false)
  let filtering = $state(false)
  let looking = $state(false)
  let list = $state<{ first: () => HTMLElement | undefined; focus: () => void; menuHere: () => void }>()
  onMount(() => {
    void view.appear()
    return () => {
      view.stop()
    }
  })
  const shownFolder = $derived(view.listing?.path ?? null)
  $effect(() => {
    if (focused && shownFolder !== null) frontTakes(untrack(() => list?.first()))
  })
  const counted = $derived.by(() => {
    const all = view.rows.length === 1 ? '1 item' : `${view.rows.length} items`
    const picked = view.rows.filter((one) => view.picked.names.has(one.name))
    if (!picked.length) return all
    const size = readableSize(picked.reduce((sum, one) => sum + one.size, 0))
    return picked.length === 1 ? `${all}, 1 selected (${size})` : `${all}, ${picked.length} selected (${size})`
  })
  function rename() {
    if (!takesChanges(view)) return
    const chosen = view.chosen
    if (chosen.length > 1) view.renamingMany = chosen
    else view.renaming = view.picked.cursor
  }
  function clear() {
    view.showWhole()
    filtering = false
  }
  function find() {
    if (view.filter.trim()) view.searchBelow(view.filter)
    else filtering = true
  }
  const some = () => view.picked.names.size > 0
  const onOne = () => view.picked.cursor !== null
  const KEYS: [ids: string[], run: () => unknown, when?: () => boolean][] = [
    [['explorer.filter'], () => (filtering = true)],
    [['explorer.search'], find],
    [['explorer.look'], () => (looking = true), onOne],
    [['explorer.preview'], () => explorerPrefs.toggle('preview')],
    [['explorer.list'], () => explorerPrefs.show('list')],
    [['explorer.grid'], () => explorerPrefs.show('grid')],
    [['explorer.columns'], () => explorerPrefs.show('columns')],
    [['explorer.parent', 'explorer.parent.alt'], () => view.up()],
    [['explorer.location'], () => (typing = true)],
    [['explorer.hidden'], () => explorerPrefs.toggle('hidden')],
    [['explorer.new-folder'], () => newFolder(view)],
    [['explorer.delete'], () => removeForGood(view, view.chosen)],
    [['tree.delete'], () => trash(view, view.chosen)],
    [['tree.rename'], rename, () => some() || onOne()],
    [['fixed.copy'], () => fileClipboard.hold(view.chosen, false), some],
    [['fixed.cut'], () => takesChanges(view) && fileClipboard.hold(view.chosen, true), some],
    [['fixed.paste'], () => paste(view)],
    [['edit.undo'], () => workspace.undoFileAction()],
    [['edit.redo', 'edit.redo.alt'], () => workspace.redoFileAction()],
  ]
  function onkey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.target instanceof HTMLInputElement) return
    const known = () =>
      KEYS.find(([ids, , when]) => ids.some((id) => shortcuts.pressed(id, event)) && (!when || when()))?.[1]
    const menus = event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)
    const run =
      event.key === 'Escape' && (view.search || view.filter)
        ? clear
        : (known() ?? (menus ? () => list?.menuHere() : null))
    if (!run) return
    event.preventDefault()
    void run()
  }
</script>

<div class="explorer" data-region="editor" {@attach tabKeys(() => focused, onkey)}>
  <ExplorerBar {view} bind:typing bind:filtering onleave={() => list?.focus()} />
  <div class="body">
    {#if explorerPrefs.places}
      <ExplorerPlaces {view} />
    {/if}
    {#if explorerPrefs.view === 'columns' && above}
      <ExplorerColumn {view} folder={above} lit={view.folder ? folderName(view.folder) : null} />
    {/if}
    <ExplorerList {view} bind:this={list} />
    {#if explorerPrefs.view === 'columns' && inside}
      <ExplorerColumn {view} folder={inside} />
    {:else if explorerPrefs.preview || explorerPrefs.view === 'columns'}
      <ExplorerPreview {view} />
    {/if}
    {#if view.renamingMany}
      <ExplorerRenameMany
        {view}
        {focused}
        paths={view.renamingMany}
        onclose={() => {
          view.renamingMany = null
          list?.focus()
        }}
      />
    {/if}
    {#if looking}
      <ExplorerLook
        {view}
        {focused}
        onclose={() => {
          looking = false
          list?.focus()
        }}
      />
    {/if}
  </div>
  {#each jobs.list.filter((one) => one.shown) as job (job.id)}
    <div class="job" role="status">
      <span class="what orden-one-line">{job.label}</span>
      <div class="orden-meter">
        <div
          class="orden-meter-fill"
          style:width="{job.total ? Math.min(100, (job.bytes / job.total) * 100) : 0}%"
        ></div>
      </div>
      <span class="far">{readableSize(job.bytes)} / {readableSize(job.total)}</span>
      <button type="button" class="orden-button is-quiet" onclick={() => jobs.cancel(job.id)}>Cancel</button>
    </div>
  {/each}
  <div class="foot" role="status">
    {#if view.said}
      <span class="said">{view.said}</span>
    {:else if view.search && !view.search.done}
      <span class="cut">Searching…</span>
    {:else if view.listing?.cut}
      <span class="cut">Only the first {localNumber(100_000)} are shown.</span>
    {/if}
    <span>{counted}</span>
  </div>
</div>

<style>
  .explorer {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    font-family: var(--font-ui);
    container-type: inline-size;
  }
  .body {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .foot {
    display: flex;
    flex: none;
    gap: var(--space-3);
    justify-content: flex-end;
    padding: var(--space-1) var(--space-3);
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .cut,
  .said {
    margin-inline-end: auto;
  }
  .said {
    color: var(--danger-word);
  }
  .job {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1fr) minmax(6rem, 14rem) auto auto;
    gap: var(--space-3);
    align-items: center;
    padding: var(--space-1) var(--space-3);
    border-top: 1px solid var(--line);
    font-size: var(--text-xs);
  }
  .what {
    color: var(--text);
  }
  .far {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
