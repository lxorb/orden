<script lang="ts">
  import { fileMark, FileMark } from '../../marks/src/api'
  import { sharedWithYou } from '../../sharing/src/api'
  import { roving } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'
  import { type SharedRow, sharedRows } from './shared-rows'

  const { tab }: { tab: { note: { shared: string | null }; shown: string } } = $props()
  const id = $derived(tab.note.shared ?? '')
  const item = $derived(sharedWithYou.rootOf(id))
  const tree = $derived(sharedWithYou.trees[id])
  const rows = $derived(tree ? sharedRows(tree, () => true) : [])
  function open(row: SharedRow) {
    if (!item || !row.note) return
    void sharedWithYou.openBelow(item, row.note, (name, bytes, mime) => workspace.keepFile(name, bytes, mime))
  }
</script>

<section class="folder" data-shared-folder aria-label={item?.name ?? tab.shown}>
  <h1 dir="auto">{item?.name ?? tab.shown}</h1>
  <nav aria-label="In this folder" use:roving>
    {#each rows as row (row.key)}
      <button
        class="orden-row"
        class:is-quiet={!row.note}
        disabled={!row.note}
        title={row.name}
        style:--depth={row.depth - 1}
        onclick={() => open(row)}
      >
        <FileMark mark={row.mark ? fileMark(row.mark) : 'file'} />
        <span class="orden-row-label" dir="auto">{row.name}</span>
      </button>
    {/each}
  </nav>
</section>

<style>
  .folder {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-6) var(--space-4);
  }
  h1,
  nav {
    max-width: var(--measure);
    margin-inline: auto;
  }
  h1 {
    margin-block: 0 var(--space-4);
    font-size: var(--text-2xl, 2rem);
  }
  nav {
    display: flex;
    flex-direction: column;
  }
  nav .orden-row {
    padding-inline-start: calc(var(--row-pad) + var(--depth, 0) * var(--row-indent));
  }
</style>
