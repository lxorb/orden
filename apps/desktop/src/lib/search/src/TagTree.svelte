<script lang="ts">
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import Undo2 from 'lucide/dist/esm/icons/undo-2.mjs'
  import { cubicOut } from 'svelte/easing'
  import { DIVIDER, longPress, menu, type MenuEntry, roving, Twist } from '../../ui-kit/src/api'
  import { search } from './panel.svelte'
  import { canWriteAt } from '../../sharing/src/api'
  import { renameTag, removeTag } from './tag-actions'
  import type { TagNode } from './tag-tree'
  import { workspace } from '../../workspace/src/api'
  import TagTree from './TagTree.svelte'
  import { dur, slide } from '../../platform/src/api'

  const { nodes, depth = 0 }: { nodes: TagNode[]; depth?: number } = $props()
  function menuFor(node: TagNode): MenuEntry[] {
    const label = workspace.undoLabel
    const writes = canWriteAt(workspace.activeSpace?.root ?? '')
    return [
      ...(writes
        ? [
            { label: 'Rename tag', icon: Pencil, run: () => void renameTag(node) },
            { label: 'Delete tag', icon: Trash2, danger: true, run: () => void removeTag(node) },
          ]
        : []),
      ...(label ? [DIVIDER, { label, icon: Undo2, run: () => void workspace.undoFileAction() }] : []),
    ]
  }
</script>

<ul
  use:roving={{
    inner: depth > 0,
    rows: '.row',
    sideways: (key, row) => {
      const path = row.dataset.tag
      if (path === undefined || (key !== 'ArrowRight' && key !== 'ArrowLeft')) return false
      const open = workspace.device.isTagOpen(path)
      if (key === 'ArrowRight' ? open : !open) return false
      workspace.device.toggleTag(path)
      return true
    },
    open: (row) => row.click(),
    peek: (row) => {
      row.click()
      row.focus()
    },
    menu: (row, at) => row.dispatchEvent(at),
  }}
>
  {#each nodes as node (node.path)}
    {@const open = workspace.device.isTagOpen(node.path)}
    <li>
      <div class="line">
        {#if node.children.length}
          <button
            class="twist"
            aria-expanded={open}
            aria-label={node.name}
            onclick={() => workspace.device.toggleTag(node.path)}
          >
            <span class="chevron"><Twist {open} /></span>
          </button>
        {/if}

        <button
          class="orden-row row"
          class:nested={!node.children.length}
          data-tag={node.path}
          style:--level={depth}
          onclick={() => search.ask(`tag:${node.path}`)}
          oncontextmenu={(event) => menu.show(event, menuFor(node), { title: node.name })}
          use:longPress={(event) => menu.show(event, menuFor(node), { title: node.name })}
        >
          <span class="orden-row-label" dir="auto">{node.name}</span>
          <span class="orden-row-meta">{node.notes}</span>
        </button>
      </div>

      {#if node.children.length && open}
        <div transition:slide={{ duration: dur(190), easing: cubicOut }}>
          <TagTree nodes={node.children} depth={depth + 1} />
        </div>
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .line {
    display: flex;
    align-items: center;
  }
  .twist {
    position: relative;
    flex: none;
    min-height: var(--row-height);
    display: flex;
    align-items: center;
    padding: 0 0 0 var(--space-1);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted);
    cursor: default;
  }
  .twist::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline: calc(-1 * var(--space-1));
  }
  :global([data-touch]) .twist::before {
    inset-inline-end: min(calc(-1 * var(--space-1)), calc(var(--icon-md) + 2 * var(--space-1) - var(--touch-target)));
  }
  .chevron {
    display: block;
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
  }
  .row {
    --lead: 2px;
    flex: 1;
    min-width: 0;
    padding-inline-start: calc(var(--level, 0) * var(--row-indent) + var(--lead));
  }
  .row.nested {
    --lead: calc(var(--icon-md) + var(--space-1));
  }
</style>
