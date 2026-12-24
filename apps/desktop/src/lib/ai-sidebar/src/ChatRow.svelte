<script lang="ts" module>
  const PIN = 'M5 1.8h3l-.4 3.1 1.9 1.8v.9H3.5v-.9l1.9-1.8zM6.5 7.6v3.6'
  const ARCHIVE = 'M2 3h9v2.2H2zM2.8 5.2v4.8h7.4V5.2M5.3 7h2.4'
</script>

<script lang="ts">
  import { agoShort } from '../../ui-controls/src/api'
  import { Icon } from '../../glyphs/src/api'
  import { brandIcon, carryAiChat, readIcon, UnreadDot } from '../../ui-kit/src/api'
  import { region } from '../../platform/src/api'
  import type { Place } from '../../windows/src/api'
  import { ai, providerBrand, stateOf, type ThreadHead } from '../../ai-providers/src/api'
  import { chat } from './chat-parts'
  import Mark from './Mark.svelte'
  import { rowName } from './marks'
  import { MORE } from './paths'
  import StateMark from './StateMark.svelte'
  import Tool from './Tool.svelte'

  interface Props {
    head: ThreadHead
    lit: boolean
    role?: 'option'
    onmenu?: (event: MouseEvent) => void
    onpoint: () => void
    place: Place
  }
  const { head, lit, role, onmenu, onpoint, place }: Props = $props()
  const state = $derived(chat.states.get(head.id) ?? stateOf(head))
  const unread = $derived(chat.unread.has(head.id))
  const brand = $derived(providerBrand(ai.provider(head.provider)?.kind, head.model))
  const logo = $derived(brand === null ? null : readIcon(brandIcon(brand)))
  const archived = $derived(state === 'archived')
</script>

<li
  class="item"
  class:has-menu={!!onmenu}
  class:away={place.away !== undefined}
  style:top={place.away === undefined ? undefined : `${place.away}px`}
  data-at={place.at}
  role="presentation"
>
  <button
    class="row"
    class:lit
    class:open={head.id === chat.head?.id}
    class:archived
    class:is-unread={unread}
    aria-label={rowName(head.title, { unread, state })}
    {role}
    aria-selected={role === 'option' ? lit : undefined}
    onpointermove={onpoint}
    draggable="true"
    ondragstart={(event) => carryAiChat(event.dataTransfer, { id: head.id, title: head.title })}
    onclick={() => void chat.openThread(head.id)}
    oncontextmenu={onmenu}
  >
    <span class="main">
      <span class="logo" aria-hidden="true"
        >{#if logo}<Icon icon={logo} />{/if}</span
      >
      {#if unread}<UnreadDot />{/if}
      <span class="title" dir="auto">{head.title || 'Untitled'}</span>
      {#if head.pinned}
        <Mark path={PIN} size="var(--icon-sm)" />
      {/if}
    </span>
  </button>
  <span class="tail">
    <StateMark {state} />
    <span class="slot">
      <span class="when">{agoShort(head.updated, region())}</span>
      <span class="acts">
        {#if !archived}
          {@const pin = () => void chat.pin(head.id, !head.pinned)}
          <Tool label={head.pinned ? 'Unpin' : 'Pin'} path={PIN} small on={!!head.pinned} onpress={pin} />
        {/if}
        <Tool
          label={archived ? 'Unarchive' : 'Archive'}
          path={ARCHIVE}
          small
          onpress={() => void chat.archive(head.id, !archived)}
        />
        {#if onmenu}
          <Tool label="More" path={MORE} small menu onpress={onmenu} />
        {/if}
      </span>
    </span>
  </span>
</li>

<style>
  .item {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    padding-block: 1px;
  }
  .item.away {
    position: absolute;
    left: 0;
    right: 0;
  }
  .row {
    grid-column: 1 / -1;
    grid-row: 1;
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
    width: 100%;
    min-height: calc(var(--row-height) + var(--space-2));
    padding: 0;
    border: 0;
    border-radius: var(--radius-row);
    background: none;
    color: var(--text);
    font-size: var(--text-row);
    text-align: start;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .main {
    grid-column: 1;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    padding-inline-start: var(--row-pad);
  }
  :global([data-touch]) .row {
    min-height: var(--row-height);
  }
  :global([data-touch]) .main {
    gap: var(--row-gap);
  }
  .row.lit {
    background: var(--surface-hover);
  }
  .row.open {
    background: var(--surface-press);
    color: var(--text-strong);
  }
  .row.archived {
    color: var(--muted);
  }
  .row.is-unread .title {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .logo {
    flex: none;
    display: block;
    width: var(--icon-md);
    height: var(--icon-md);
    color: var(--muted-strong);
  }
  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title + :global(svg) {
    color: var(--muted);
  }
  .tail {
    grid-column: 2;
    grid-row: 1;
    display: flex;
    align-items: center;
    gap: var(--row-gap);
    padding-inline: var(--row-gap) var(--row-pad);
    pointer-events: none;
  }
  .slot {
    display: grid;
    align-items: center;
    justify-items: start;
  }
  .slot > * {
    grid-area: 1 / 1;
  }
  .when {
    color: var(--muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .acts {
    display: flex;
    gap: 1px;
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .item:hover .acts,
  .item:focus-within .acts,
  :global([data-touch]) .acts {
    opacity: 1;
    pointer-events: auto;
  }
  .item:hover .when,
  .item:focus-within .when,
  :global([data-touch]) .when {
    visibility: hidden;
  }
</style>
