<script lang="ts">
  import { quietly } from '../../platform/src/api'
  import { type Entry, type Listing, listFolder, watchFolder } from './commands'
  import EntryMark from './EntryMark.svelte'
  import { under } from './follow'
  import { between, linesDrawn } from './keys'
  import { openFile } from './open'
  import { ordered, sortShown } from './order'
  import { explorerPrefs } from './prefs.svelte'
  import type { ExplorerView } from './view.svelte'

  const { view, folder, lit = null }: { view: ExplorerView; folder: string; lit?: string | null } = $props()
  let listing = $state.raw<Listing | null>(null)
  const SETTLED_MS = 120
  $effect(() => {
    const at = folder
    let latest: Promise<Listing> | null = null
    let stopWatching: (() => void) | null = null
    const read = async () => {
      const asked = (latest = listFolder(at))
      const found = (await asked.catch(quietly)) ?? null
      if (latest !== asked) return
      listing = found
      if (found) stopWatching ??= watchFolder(found.path, () => void read())
    }
    const waiting = setTimeout(() => void read(), SETTLED_MS)
    return () => {
      latest = null
      clearTimeout(waiting)
      stopWatching?.()
    }
  })
  const rows = $derived(ordered(listing?.entries ?? [], sortShown(explorerPrefs.sort, false), explorerPrefs.hidden))
  let scrollTop = $state(0)
  let height = $state(0)
  let rowHeight = $state(28)
  let scroller = $state<HTMLElement>()
  const drawn = $derived(between(...linesDrawn(rows.length, rowHeight, scrollTop, height)))
  function measure(node: HTMLElement) {
    if (node.offsetHeight > 0) rowHeight = node.offsetHeight
  }
  const pathOf = (entry: Entry) => under(listing?.path ?? folder, entry.name)
  function press(entry: Entry) {
    const path = pathOf(entry)
    if (entry.folder) void view.go(path)
    else void openFile(path)
  }
</script>

<div
  class="column"
  bind:this={scroller}
  bind:clientHeight={height}
  onscroll={() => (scrollTop = scroller?.scrollTop ?? 0)}
>
  <ul class="room orden-plain-list" style:height="{rows.length * rowHeight}px">
    {#each drawn as index (rows[index]?.name ?? index)}
      {@const entry = rows[index]}
      {#if entry}
        <li style:top="{index * rowHeight}px" use:measure>
          <button
            class="orden-row"
            class:is-on={lit === entry.name}
            class:is-quiet={entry.hidden}
            tabindex="-1"
            onclick={() => press(entry)}
          >
            <EntryMark path={pathOf(entry)} folder={entry.folder} />
            <span class="orden-row-label">{entry.name}</span>
          </button>
        </li>
      {/if}
    {/each}
  </ul>
</div>

<style>
  .column {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: var(--space-1);
    overflow-y: auto;
    border-inline-end: 1px solid var(--line);
  }
  .room {
    position: relative;
  }
  .room > li {
    position: absolute;
    inset-inline: 0;
  }
</style>
