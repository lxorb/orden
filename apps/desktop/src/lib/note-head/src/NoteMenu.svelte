<script lang="ts">
  import type { IconNode } from 'lucide'
  import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs'
  import Eye from 'lucide/dist/esm/icons/eye.mjs'
  import BookOpen from 'lucide/dist/esm/icons/book-open.mjs'
  import Code from 'lucide/dist/esm/icons/code.mjs'
  import ChevronsDownUp from 'lucide/dist/esm/icons/chevrons-down-up.mjs'
  import ListChevronsDownUp from 'lucide/dist/esm/icons/list-chevrons-down-up.mjs'
  import ListChevronsUpDown from 'lucide/dist/esm/icons/list-chevrons-up-down.mjs'
  import { tick } from 'svelte'
  import { backOut } from 'svelte/easing'
  import { quietly, stepped, Submenu } from '../../ui-kit/src/api'
  import { Avatar } from '../../accounts-ui/src/api'
  import { updatesOf, importantOf, showUpdates } from '../../history/src/api'
  import Activity from './Activity.svelte'
  import { whenOf, wordsIn } from './said'
  import { type CommandExtension, portOf } from '@orden/contracts'
  import { views } from '../../panes/src/api'
  import { isMarkdownPath, LAYER, scale } from '../../platform/src/api'
  import { awayEntries } from '../../row-menu/src/api'
  import { workspace } from '../../workspace/src/api'
  import Icon from './Icon.svelte'
  import { noteHeadRows, type Row } from './menu-rows'

  const {
    paneId,
    path,
    kind,
    typed,
    onclose,
  }: { paneId: string; path: string; kind: string; typed: boolean; onclose: () => void } = $props()
  const VIEW_ICONS: Record<string, IconNode> = {
    reading: BookOpen,
    source: Code,
    'view.fold': ChevronsDownUp,
    'view.fold-all': ListChevronsDownUp,
    'view.unfold-all': ListChevronsUpDown,
  }
  let element = $state<HTMLElement>()
  let viewRow = $state<HTMLElement>()
  let viewing = $state.raw<readonly CommandExtension[] | null>(null)
  const opened = new Submenu<'view' | 'activity'>(
    (key) => {
      if (key === 'view') void openView()
    },
    () => element?.querySelector('[data-side], .activity')?.getBoundingClientRect(),
  )
  const pointed = (key: typeof opened.open) => (event: PointerEvent) => {
    if (event.pointerType !== 'touch') opened.hover(key, { x: event.clientX, y: event.clientY })
  }
  const written = $derived(
    kind === 'note' && isMarkdownPath(path) ? workspace.tabs.find((one) => one.path === path) : undefined,
  )
  const done = (run: () => void) => () => {
    onclose()
    run()
  }
  const rows = $derived(noteHeadRows(path, kind, typed, done))
  async function openView() {
    if (viewing !== null) return
    const commands = portOf('commands.app')
    const all = commands.ok ? await commands.value.rows(views.of(paneId)) : []
    viewing = Object.keys(VIEW_ICONS).flatMap((id) => all.find((one) => one.id === id) ?? [])
  }
  async function enterView(keys: boolean) {
    opened.now('view')
    if (!keys) return
    await openView()
    await tick()
    element?.querySelector<HTMLElement>('[data-side] button:not(:disabled)')?.focus()
  }
  function onViewKey(event: KeyboardEvent) {
    if (event.key !== 'ArrowRight') return
    event.preventDefault()
    void enterView(true)
  }
  function onSideKey(event: KeyboardEvent) {
    const list = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled)')]
    const at = list.findIndex((one) => one === document.activeElement)
    const back = event.key === 'ArrowLeft'
    const to = back ? viewRow : list[stepped(event.key, at < 0 ? null : at, list.length, true) ?? -1]
    if (!to) return
    event.preventDefault()
    if (back) opened.now(null)
    to.focus()
  }
</script>

<div class="orden-layer menu" role="menu" tabindex="-1" bind:this={element} onpointerleave={() => opened.leave()}>
  {#each rows.slice(0, 1) as row (row.id)}
    {@render item(row)}
  {/each}
  {#if kind === 'note'}
    <div class="sub" role="none">
      <button
        bind:this={viewRow}
        class="orden-row item"
        class:is-picked={opened.open === 'view'}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={opened.open === 'view'}
        onclick={(event) => void enterView(event.detail === 0)}
        onkeydown={onViewKey}
        onpointermove={pointed('view')}
      >
        <Icon icon={Eye} size="md" /><span class="orden-row-label">View</span><Icon icon={ChevronRight} />
      </button>
      {#if opened.open === 'view' && viewing}
        <div
          class="orden-layer menu side"
          role="menu"
          tabindex="-1"
          data-side
          onpointermove={() => opened.stay()}
          onkeydown={onSideKey}
        >
          {#each viewing as one (one.id)}
            <button
              class="orden-row item"
              type="button"
              role="menuitem"
              disabled={one.disabled}
              onclick={done(one.run)}
            >
              <Icon icon={VIEW_ICONS[one.id] ?? Eye} size="md" /><span class="orden-row-label">{one.label}</span>
              {#if one.checked}<span class="tick">✓</span>{/if}
              {#if one.hint}<span class="key">{one.hint}</span>{/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
  {#each rows.slice(1) as row (row.id)}
    {@render item(row)}
  {/each}
  {#each awayEntries(path) as one (one?.label)}
    {#if one}
      {@render item({ ...one, id: one.label, run: done(one.run) })}
    {:else}
      <hr class="orden-menu-line" />
    {/if}
  {/each}
  {#await quietly(updatesOf(path)) then updates}
    {@const last = updates.find((one) => one.kind === 'edited' || one.kind === 'created')}
    {#if last}
      {@const { avatar, person, who } = last}
      <div class="edited-at" role="none">
        <button
          class="orden-press edited"
          class:on={opened.open === 'activity'}
          type="button"
          onclick={done(() => showUpdates())}
          onpointermove={pointed('activity')}
        >
          <span class="label">Last edited<Icon icon={ChevronRight} /></span>
          <span class="who">
            <Avatar
              face={{
                name: who || 'Someone',
                avatar: avatar ? { s: avatar, l: avatar } : null,
                key: person ?? who,
              }}
              size={20}
            />
            {who || 'Someone'}
          </span>
          <span class="meta"
            ><span>{whenOf(last.at)}</span>{#if written}<span>{wordsIn(written.drawn).toLocaleString('en')} words</span
              >{/if}</span
          >
        </button>
        {#if opened.open === 'activity'}
          <Activity
            updates={importantOf(updates).slice(0, 6)}
            onstay={() => opened.stay()}
            onpick={(at?: number) => done(() => showUpdates(at))()}
          />
        {/if}
      </div>
    {/if}
  {/await}
</div>

{#snippet item(row: Row)}
  <button
    class="orden-row item"
    class:is-warning={row.danger}
    type="button"
    role={row.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
    aria-checked={row.checked}
    onclick={row.run}
    onpointermove={pointed(null)}
  >
    {#key row.icon}<span class="mark" in:scale={{ duration: LAYER.rise, start: 0.5, easing: backOut }}
        ><Icon icon={row.icon} size="md" /></span
      >{/key}<span class="orden-row-label">{row.label}</span>
    {#if row.checked !== undefined}<span class="orden-switch small" class:on={row.checked} aria-hidden="true"
      ></span>{/if}
  </button>
{/snippet}

<style>
  .menu {
    position: relative;
    width: 264px;
    margin-top: var(--space-and-half);
    padding: var(--space-1);
    font-family: var(--font-ui);
    pointer-events: auto;
  }
  .item {
    color: var(--text);
  }
  .mark {
    display: inline-flex;
    flex: none;
  }
  .item :global(svg:first-child) {
    margin-inline-end: var(--space-1);
    color: var(--muted);
  }
  .item :global(svg:last-child:not(:first-child)) {
    margin-inline-start: auto;
    color: var(--muted);
  }
  .sub {
    position: relative;
  }
  .side {
    position: absolute;
    top: calc(-1 * var(--space-1) - 1px);
    inset-inline-end: calc(100% + var(--space-1) + 6px);
    margin: 0;
    width: 230px;
  }
  .tick {
    margin-inline-start: auto;
    color: var(--accent-word);
    font-size: var(--text-sm);
  }
  .key {
    margin-inline-start: auto;
    padding-inline-start: var(--space-3);
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .tick + .key {
    margin-inline-start: var(--space-2);
  }
  .edited-at {
    position: relative;
    margin-top: var(--space-1);
    padding-top: var(--space-1);
    border-top: 1px solid var(--line);
  }
  .edited {
    display: flex;
    flex-direction: column;
    gap: var(--space-and-half);
    width: 100%;
    padding: var(--space-1) var(--row-pad) var(--space-2);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--text-strong);
    font-family: var(--font-ui);
    text-align: start;
    cursor: default;
  }
  .edited.on {
    background: var(--surface-hover);
  }
  .label {
    display: flex;
    align-items: center;
    width: 100%;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
  .label :global(svg) {
    margin-inline-start: auto;
  }
  .who {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .meta {
    display: flex;
    gap: var(--space-3);
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .small {
    margin-inline-start: auto;
    transform: scale(0.82);
    transform-origin: right center;
  }
</style>
