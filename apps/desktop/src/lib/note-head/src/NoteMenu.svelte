<script lang="ts">
  import type { IconNode } from 'lucide'
  import Archive from 'lucide/dist/esm/icons/archive.mjs'
  import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
  import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs'
  import Eye from 'lucide/dist/esm/icons/eye.mjs'
  import History from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs'
  import ImageIcon from 'lucide/dist/esm/icons/image.mjs'
  import ImageOff from 'lucide/dist/esm/icons/image-off.mjs'
  import KeyRound from 'lucide/dist/esm/icons/key-round.mjs'
  import LockOpen from 'lucide/dist/esm/icons/lock-open.mjs'
  import Shield from 'lucide/dist/esm/icons/shield.mjs'
  import ShieldOff from 'lucide/dist/esm/icons/shield-off.mjs'
  import Bot from 'lucide/dist/esm/icons/bot.mjs'
  import BookOpen from 'lucide/dist/esm/icons/book-open.mjs'
  import Code from 'lucide/dist/esm/icons/code.mjs'
  import ChevronsDownUp from 'lucide/dist/esm/icons/chevrons-down-up.mjs'
  import ListChevronsDownUp from 'lucide/dist/esm/icons/list-chevrons-down-up.mjs'
  import ListChevronsUpDown from 'lucide/dist/esm/icons/list-chevrons-up-down.mjs'
  import { tick } from 'svelte'
  import { backOut } from 'svelte/easing'
  import { stepped, Submenu } from '../../ui-kit/src/api'
  import { Avatar } from '../../accounts-ui/src/api'
  import { type Update, updatesOf, importantOf, showUpdates } from '../../history/src/api'
  import Activity from './Activity.svelte'
  import { whenOf, wordsIn } from './said'
  import { type CommandExtension, portOf } from '@orden/contracts'
  import { COVER_KEY } from '@orden/markdown/cover'
  import { links } from '../../link-index/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { views } from '../../panes/src/api'
  import { isMarkdownPath, LAYER, scale } from '../../platform/src/api'
  import { canWriteAt, LOCK_MARK, protectEntries } from '../../sharing/src/api'
  import { noteCovers, workspace } from '../../workspace/src/api'
  import Icon from './Icon.svelte'
  import { lockKeeping, unlockKeeping } from './focus-back'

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
  const VIEW_IDS = Object.keys(VIEW_ICONS)
  const PROTECT_ICONS: Record<string, IconNode> = {
    protect: Shield,
    lock: KeyRound,
    agents: Bot,
    unprotect: ShieldOff,
  }
  interface Row {
    id: string
    icon: IconNode
    label: string
    checked?: boolean
    toggles?: boolean
    run: () => void
  }
  let updates = $state<readonly Update[] | null>(null)
  let element = $state<HTMLElement>()
  let viewRow = $state<HTMLElement>()
  type Opened = 'view' | 'activity'
  const opened = new Submenu<Opened>(
    (key) => {
      if (key === 'view') void openView()
    },
    () => element?.querySelector('[data-side], .activity')?.getBoundingClientRect(),
  )
  const side = $derived(opened.open === 'view')
  const activity = $derived(opened.open === 'activity')
  const pointed = (key: Opened | null) => (event: PointerEvent) => {
    if (event.pointerType !== 'touch') opened.hover(key, { x: event.clientX, y: event.clientY })
  }
  const last = $derived(updates?.find((one) => one.kind === 'edited' || one.kind === 'created') ?? null)
  const words = $derived.by(() => {
    if (kind !== 'note' || !isMarkdownPath(path)) return null
    const tab = workspace.tabs.find((one) => one.path === path)
    return tab ? wordsIn(tab.doc) : null
  })
  $effect(() => {
    const at = path
    void updatesOf(at)
      .then((all) => {
        if (at === path) updates = all
      })
      .catch(() => (updates = []))
  })
  function pickUpdate(at: number) {
    onclose()
    showUpdates(at)
  }
  let viewing = $state<readonly CommandExtension[] | null>(null)
  const writes = $derived(canWriteAt(path))
  const held = $derived(pageLock.state(path))
  const archived = $derived(held === 'archived')
  const covered = $derived(links.coverOf(path) !== null || workspace.itemMeta.valueOf(path, COVER_KEY) !== null)
  function done(run: () => void) {
    return () => {
      onclose()
      run()
    }
  }
  const rows = $derived.by(() => {
    const out: Row[] = [
      {
        id: 'history',
        icon: History,
        label: 'Version history',
        run: done(() => showUpdates()),
      },
    ]
    if (kind === 'note' && isMarkdownPath(path) && writes && !archived) {
      out.push({
        id: 'cover',
        icon: ImageIcon,
        label: covered ? 'Change cover' : 'Set cover',
        run: done(() => void noteCovers().then((one) => one.chooseCover(path))),
      })
      if (covered) {
        out.push({
          id: 'uncover',
          icon: ImageOff,
          label: 'Remove cover',
          run: done(() => void noteCovers().then((one) => one.removeCover(path))),
        })
      }
    }
    if (held === 'locked') {
      out.push({
        id: 'page-lock',
        icon: LOCK_MARK,
        label: 'Unlock page',
        run: () => void unlockKeeping(path, paneId, { now: false }),
      })
    } else if (pageLock.lockable(path)) {
      out.push({ id: 'page-lock', icon: LockOpen, label: 'Lock page', run: () => lockKeeping(path, typed) })
    }
    const archiving = portOf('archive')
    if (writes && archiving.ok) {
      out.push(
        archived
          ? {
              id: 'unarchive',
              icon: ArchiveRestore,
              label: 'Unarchive',
              run: done(() => void archiving.value.unarchive(path)),
            }
          : { id: 'archive', icon: Archive, label: 'Archive', run: done(() => void archiving.value.archive([path])) },
      )
    }
    for (const entry of protectEntries(path)) {
      if (entry.id === 'lock-all') continue
      const toggles = entry.id === 'agents'
      out.push({
        id: `protect-${entry.id}`,
        icon: PROTECT_ICONS[entry.id] ?? Shield,
        label: entry.id === 'lock' ? 'Lock with password' : entry.label,
        ...(toggles ? { toggles, checked: entry.checked === true } : {}),
        run: toggles ? entry.run : done(entry.run),
      })
    }
    return out
  })
  async function openView() {
    if (viewing !== null) return
    const commands = portOf('commands.app')
    const all = commands.ok ? await commands.value.rows(views.of(paneId)) : []
    viewing = VIEW_IDS.flatMap((id) => all.find((one) => one.id === id) ?? [])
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
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      opened.now(null)
      viewRow?.focus()
      return
    }
    const at = list.findIndex((one) => one === document.activeElement)
    const moved = stepped(event.key, at < 0 ? null : at, list.length, true)
    if (moved === null) return
    event.preventDefault()
    list[moved]?.focus()
  }
</script>

<div class="orden-layer menu" role="menu" bind:this={element} onpointerleave={() => opened.leave()}>
  {#each rows.slice(0, 1) as row (row.id)}
    {@render item(row)}
  {/each}
  {#if kind === 'note'}
    <div class="sub" role="none">
      <button
        bind:this={viewRow}
        class="orden-row item"
        class:is-picked={side}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={side}
        onclick={(event) => void enterView(event.detail === 0)}
        onkeydown={onViewKey}
        onpointermove={pointed('view')}
      >
        <Icon icon={Eye} size="md" /><span class="orden-row-label">View</span><Icon icon={ChevronRight} />
      </button>
      {#if side && viewing}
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
  {#if last}
    <div
      class="edited-at"
      role="none"
      onpointermove={(event) => {
        if (event.target instanceof Element && event.target.closest('.activity')) opened.stay()
      }}
    >
      <button
        class="edited"
        class:on={activity}
        type="button"
        onclick={done(() => showUpdates())}
        onpointermove={pointed('activity')}
      >
        <span class="label">Last edited<Icon icon={ChevronRight} /></span>
        <span class="who">
          <Avatar
            face={{
              name: last.who || 'Someone',
              avatar: last.avatar ? { s: last.avatar, l: last.avatar } : null,
              key: last.person ?? last.who,
            }}
            size={20}
          />
          {last.who || 'Someone'}
        </span>
        <span class="meta"
          ><span>{whenOf(last.at)}</span>{#if words !== null}<span>{words.toLocaleString('en')} words</span>{/if}</span
        >
      </button>
      {#if activity && updates}
        <Activity updates={importantOf(updates).slice(0, 6)} onpick={pickUpdate} onall={done(() => showUpdates())} />
      {/if}
    </div>
  {/if}
</div>

{#snippet item(row: Row)}
  <button
    class="orden-row item"
    type="button"
    role={row.toggles ? 'menuitemcheckbox' : 'menuitem'}
    aria-checked={row.toggles ? row.checked : undefined}
    onclick={row.run}
    onpointermove={pointed(null)}
  >
    {#key row.icon}<span class="mark" in:scale={{ duration: LAYER.rise, start: 0.5, easing: backOut }}
        ><Icon icon={row.icon} size="md" /></span
      >{/key}<span class="orden-row-label">{row.label}</span>
    {#if row.toggles}<span class="orden-switch small" class:on={row.checked} aria-hidden="true"></span>{/if}
  </button>
{/snippet}

<style>
  .menu {
    position: relative;
    width: 264px;
    margin-top: 6px;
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
    color: var(--accent);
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
    gap: 6px;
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
