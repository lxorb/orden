<script lang="ts">
  import type { IconNode } from 'lucide'
  import Archive from 'lucide/dist/esm/icons/archive.mjs'
  import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
  import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Lock from 'lucide/dist/esm/icons/lock.mjs'
  import LockOpen from 'lucide/dist/esm/icons/lock-open.mjs'
  import Pen from 'lucide/dist/esm/icons/pen.mjs'
  import Plus from 'lucide/dist/esm/icons/plus.mjs'
  import RotateCcwClock from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs'
  import TextCursor from 'lucide/dist/esm/icons/text-cursor.mjs'
  import Undo2 from 'lucide/dist/esm/icons/undo-2.mjs'
  import type { Update, UpdateKind } from '../../history/src/api'
  import { agoShort } from '../../ui-controls/src/api'
  import { SHARED_MARK } from '../../ui-kit/src/api'
  import Icon from './Icon.svelte'
  import { saidOf } from './said'

  const { updates, onstay, onpick }: { updates: readonly Update[]; onstay: () => void; onpick: (at?: number) => void } =
    $props()
  const ICONS: Record<UpdateKind, IconNode> = {
    created: Plus,
    edited: Pen,
    renamed: TextCursor,
    locked: Lock,
    unlocked: LockOpen,
    archived: Archive,
    unarchived: ArchiveRestore,
    shared: SHARED_MARK,
    unshared: SHARED_MARK,
    published: Globe,
    unpublished: Globe,
    restored: Undo2,
  }
</script>

<div class="orden-layer activity" role="menu" tabindex="-1" onpointermove={onstay}>
  <p class="title">Activity</p>
  {#each updates as update (`${update.at}:${update.kind}`)}
    <button class="act" type="button" role="menuitem" onclick={() => onpick(update.at)}>
      <span class="mark"><Icon icon={ICONS[update.kind]} /></span>
      <span class="what">{saidOf(update)}</span>
      <span class="when">{agoShort(update.at, 'en')}</span>
    </button>
  {/each}
  <button class="act all" type="button" role="menuitem" onclick={() => onpick()}>
    <span class="mark plain"><Icon icon={RotateCcwClock} /></span>
    <span class="what">All updates</span>
    <Icon icon={ChevronRight} />
  </button>
</div>

<style>
  .activity {
    position: absolute;
    bottom: 0;
    inset-inline-end: calc(100% + var(--space-1) + 6px);
    width: 290px;
    padding: var(--space-1);
    font-family: var(--font-ui);
  }
  .title {
    margin: var(--space-1) var(--row-pad);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
  .act {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: 34px;
    padding: 0 var(--row-pad);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: start;
    cursor: default;
  }
  @media (hover: hover) {
    .act:hover {
      background: var(--surface-hover);
    }
  }
  .all {
    margin-top: var(--space-1);
    border-top: 1px solid var(--line);
    border-radius: 0 0 var(--radius-row) var(--radius-row);
  }
  .mark {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--muted-strong);
  }
  .mark.plain {
    background: none;
  }
  .what {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .when {
    flex: none;
    color: var(--muted);
    font-size: var(--text-xs);
  }
</style>
