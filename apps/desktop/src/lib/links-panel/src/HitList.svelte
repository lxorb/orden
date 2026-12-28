<script lang="ts">
  import { tick } from 'svelte'
  import { fileMark, FileMark } from '../../marks/src/api'
  import type { Outgoing, Reference } from '../../link-index/src/api'
  import { linkPieces, shownLine } from './link-line'
  import { roving } from '../../ui-kit/src/api'
  import { shownName, folderOf, insideSpace } from '../../platform/src/api'
  import { LongList } from '../../windows/src/api'
  import { workspace, middleOpens } from '../../workspace/src/api'

  type Row = Reference | Outgoing
  const {
    rows: all,
    onpick,
  }: {
    rows: readonly Row[]
    onpick: (row: Row, press: MouseEvent) => void
  } = $props()
  const WALK = {
    rows: '.hit',
    open: (row: HTMLElement) => row.click(),
  }
  const root = $derived(workspace.activeSpace?.root ?? null)
  const noteOf = (row: Row): string | null => ('to' in row ? row.to : row.path)
  function placeOf(row: Row) {
    const note = noteOf(row)
    return {
      mark: note === null ? 'note' : fileMark(row.name),
      path: note === null || root === null ? undefined : insideSpace(root, note),
      folder: note === null ? '' : folderOf(note),
    } as const
  }
  const LEAST = 40
  let list = $state<HTMLUListElement>()
  const long = new LongList({
    items: () => all,
    key: (row, at) => `${row.path}:${row.line}:${at}`,
    height: (row) => row || LEAST,
  })
  async function reach(index: number): Promise<HTMLElement | null> {
    long.reach(index)
    await tick()
    return list?.querySelector<HTMLElement>(`li[data-row="${index}"] .hit`) ?? null
  }
  const indexOf = (row: HTMLElement) => Number(row.closest('li')?.dataset.row ?? -1)
</script>

<ul
  class="orden-plain-list"
  bind:this={list}
  {@attach long.follow}
  style:padding-block="{long.above}px {long.below}px"
  use:roving={{
    ...WALK,
    long: {
      count: () => all.length,
      indexOf,
      labels: () => all.map((one) => `${shownName(one.name)} ${shownLine(one.text)}`),
      reach,
    },
  }}
>
  {#each long.drawn as { item, key, row } (key)}
    {@const place = placeOf(item)}
    <li {...row}>
      <button
        class="orden-row hit"
        class:missing={noteOf(item) === null}
        onclick={(event) => onpick(item, event)}
        use:middleOpens={(event) => onpick(item, event)}
      >
        <FileMark mark={place.mark} path={place.path} />
        <span class="words">
          <span class="head">
            <span class="orden-row-label">{shownName(item.name)}</span>
            {#if place.folder}<span class="orden-row-meta">{place.folder}</span>{/if}
          </span>
          <span class="hit-line"
            >{#each linkPieces(item.text) as piece, at (at)}{#if piece.link}<span class="link">{piece.text}</span
                >{:else}{piece.text}{/if}{/each}</span
          >
        </span>
      </button>
    </li>
  {/each}
</ul>

<style>
  .hit {
    align-items: flex-start;
    padding-top: var(--space-1);
    padding-bottom: var(--space-1);
  }
  .hit :global(.mark) {
    margin-top: calc((1lh - var(--icon-md)) / 2);
  }
  .words {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: var(--row-gap);
    min-width: 0;
  }
  .hit-line {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted-strong);
    font-size: var(--text-xs);
  }
  .link {
    color: var(--accent);
  }
  .missing .orden-row-label {
    color: var(--muted);
    text-decoration: underline dotted;
    text-underline-offset: 0.16em;
  }
  :global([data-touch]) .hit-line {
    font-size: var(--text-sm);
  }
  ul {
    position: relative;
  }
</style>
