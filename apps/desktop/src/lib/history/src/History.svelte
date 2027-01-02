<script lang="ts">
  import Sparkles from 'lucide/dist/esm/icons/sparkles.mjs'
  import { Glyph } from '../../ui-controls/src/api'
  import { protection } from '../../protect/src/api'
  import { Cross, layer, scrollbar, Unloaded } from '../../ui-kit/src/api'
  import { recovery } from './recovery.svelte'
  import { pageLock } from '../../page-lock/src/api'
  import { fade, forReader, LAYER, loadedFor, quietly } from '../../platform/src/api'
  import { Avatar } from '../../faces/src/api'
  import { NoteDoc, Tab } from '../../documents/src/api'
  import { readingSurface } from '../../surfaces/src/api'
  import { workspace } from '../../workspace/src/api'
  import { pagesOf } from './pages'
  import { versionText } from './versions'
  import { before, type Listed, listedOf, standing } from './updates'
  import { dayOf, doing, gist, timeOf } from './words'
  import { hearAsked, takeAsked } from './api'

  const {
    open,
    onclose,
    head,
  }: { open: boolean; onclose: () => void; head?: (host: HTMLElement, tab: Tab) => () => void } = $props()
  let choice = $state<string | number | null>(null)
  let list = $state<HTMLElement>()
  let view = $state<HTMLElement>()
  const shut = $derived(protection.locked(workspace.active?.path))
  const path = $derived(workspace.active?.path ?? null)
  const MARKS = new Set(['created', 'edited', 'restored'])
  const keyOf = (one: Listed): string => `${one.at}:${one.kind}`
  const lists = loadedFor(() => (open && !shut ? path : null), listedOf)
  const listed = $derived(lists.now?.value ?? [])
  const picked = $derived(
    (typeof choice === 'number' ? nearest(listed, choice) : listed.find((one) => keyOf(one) === choice)) ??
      listed[0] ??
      null,
  )
  const texts = loadedFor(
    () => (picked ? `${path}\n${keyOf(picked)}` : null),
    async () => (picked ? textOf(picked) : null),
  )
  const shown = $derived(texts.now?.value)
  $effect(() => {
    if (open && shut) onclose()
  })
  $effect(() => {
    if (open && workspace.active?.note) return onclose
  })
  $effect(() => hearAsked((at) => (choice = at)))
  $effect(() => {
    if (open && path) choice = takeAsked()
  })
  function nearest(found: Listed[], at: number): Listed | undefined {
    let best: Listed | undefined
    for (const one of found) if (!best || Math.abs(one.at - at) < Math.abs(best.at - at)) best = one
    return best
  }
  async function textOf(one: Listed): Promise<{ text: string; was: string | null; tab: Tab } | null> {
    const standsAt = standing(listed, one)
    const note = workspace.active?.note
    if (!standsAt || !note) return null
    const prior = MARKS.has(one.kind) ? before(listed, one) : null
    const from = forReader(path ?? '')
    const older = prior ? versionText(prior, from).catch(quietly) : null
    const text = await versionText(standsAt, from)
    const [was, is] = pagesOf((await older) ?? null, text)
    const { name, lent, pasted } = note
    const page = new NoteDoc({ kind: 'note', path, name, text: is, dirty: false, lent }, () => undefined)
    page.pasted = pasted
    return { text, was, tab: new Tab(page, '') }
  }
  interface Row {
    day?: string
    update?: Listed
  }
  const rows = $derived.by((): Row[] => {
    const out: Row[] = []
    let said = ''
    const now = Date.now()
    for (const update of listed) {
      const day = dayOf(update.at, now)
      if (day !== said) {
        out.push({ day })
        said = day
      }
      out.push({ update })
    }
    return out
  })
  async function restore(text = shown?.text, tab = workspace.active) {
    if (!text || !tab?.path || !pageLock.editable(tab.note)) return
    if (await recovery.putBack(text, tab, () => void restore(text, tab))) onclose()
  }
  function step(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    if (!picked) return
    const at = listed.indexOf(picked) + (event.key === 'ArrowDown' ? 1 : -1)
    const next = listed[at]
    if (!next) return
    event.preventDefault()
    choice = keyOf(next)
    queueMicrotask(() => list?.querySelector<HTMLElement>('button.active')?.focus())
  }
  $effect(() => layer({ source: path === null ? 'names' : { path }, drawn: () => [view] }, open, onclose))
</script>

{#snippet person(update: Listed)}
  <Avatar
    face={{
      name: update.who || 'Someone',
      avatar: update.avatar ? { s: update.avatar, l: update.avatar } : null,
      key: update.person ?? update.who,
    }}
  />
{/snippet}

{#if open}
  <section
    bind:this={view}
    class="view"
    data-covers
    aria-label="Version history"
    transition:fade={{ duration: LAYER.fade }}
  >
    <header>
      <h2 class="orden-one-line">Version history</h2>
      <span class="name orden-one-line">{workspace.active?.shown ?? ''}</span>
      {#if pageLock.editable(workspace.active?.note)}
        <button
          class="orden-button restore"
          aria-label="Restore this version"
          disabled={!shown?.text}
          onclick={() => void restore()}
        >
          Restore<span class="which">&nbsp;this version</span>
        </button>
      {/if}
      <button class="orden-glyph shut" aria-label="Close" title="Close" onclick={onclose}>
        <Cross />
      </button>
    </header>

    {#if !path || shut || lists.now?.value?.length === 0}
      <p class="empty">No earlier versions yet.</p>
    {:else}
      <div class="split">
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <ul class="updates" use:scrollbar bind:this={list} onkeydown={step}>
          {#each rows as row (row.day ?? `${row.update?.at}-${row.update?.kind}`)}
            {#if row.day}
              <li class="day"><p class="orden-section">{row.day}</p></li>
            {:else if row.update}
              {@const update = row.update}
              <li>
                <button class="orden-press" class:active={update === picked} onclick={() => (choice = keyOf(update))}>
                  {@render person(update)}
                  <span class="what">
                    <span class="said"
                      ><b>{update.who || 'Someone'}</b>{#if update.ai}
                        {@const label = `With ${update.ai}`}
                        <span class="ai" role="img" aria-label={label} title={label}><Glyph node={Sparkles} /></span
                        >{/if}
                      {doing(update)}</span
                    >
                    {#if gist(update)}
                      <span class="gist">{gist(update)}</span>
                    {/if}
                  </span>
                  <time>{timeOf(update.at)}</time>
                </button>
              </li>
            {/if}
          {/each}
        </ul>

        {#if shown}
          {#await readingSurface() then Reading}
            <Reading tab={shown.tab} was={shown.was} focused={false} {head} />
          {:catch}
            <Unloaded />
          {/await}
        {:else if shown === null}
          <p class="empty">No saved text for this update.</p>
        {/if}
      </div>
    {/if}
  </section>
{/if}

<style>
  .view {
    position: absolute;
    inset: 0 var(--right-inset, var(--card-inset)) 0 var(--left-inset, var(--card-inset));
    z-index: var(--z-sheet);
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--bg);
    border-radius: var(--left-edge, var(--card-radius)) var(--right-edge, var(--card-radius)) 0 0;
    box-shadow:
      var(--card-shadow),
      0 0 0 1px var(--card-edge);
    overflow: hidden;
  }
  header {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-5);
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .name {
    flex: 1;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .restore {
    flex: none;
    gap: 0;
  }
  .shut :global(.orden-cross) {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
  .empty {
    margin: auto;
    padding: var(--space-5);
    color: var(--muted);
    font-size: var(--text-sm);
    text-align: center;
  }
  .split {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .updates {
    width: 22rem;
    max-width: 45%;
    flex: none;
    margin: 0;
    padding: var(--space-3) var(--space-2);
    list-style: none;
    overflow-y: auto;
    border-inline-end: 1px solid var(--line);
  }
  .day p {
    margin: var(--space-4) var(--space-2) var(--space-1);
  }
  .day:first-child p {
    margin-top: 0;
  }
  .updates button {
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    padding: var(--space-2);
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: start;
    cursor: default;
  }
  .updates button.active {
    background: var(--accent-soft);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
  }
  .said {
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .said b {
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .ai {
    --mark: var(--icon-sm);
    display: inline-flex;
    margin-inline-start: var(--space-1);
    vertical-align: middle;
    color: var(--muted);
  }
  .gist {
    font-size: var(--text-xs);
    color: var(--muted);
  }
  time {
    flex: none;
    font-size: var(--text-xs);
    color: var(--muted);
    line-height: 1.7;
  }
  :global([data-touch]) .view {
    inset: 0;
    border-radius: 0;
    padding-bottom: var(--touch-bottom);
  }
  :global([data-narrow]) header {
    gap: var(--space-2);
    padding-inline-start: var(--space-4);
  }
  :global([data-narrow]) :is(.name, .which) {
    display: none;
  }
  :global([data-narrow]) h2 {
    flex: 1;
  }
  :global([data-touch]) .split {
    flex-direction: column;
  }
  :global([data-touch]) .updates {
    width: auto;
    max-width: none;
    max-height: 40%;
    border-inline-end: none;
    border-bottom: 1px solid var(--line);
  }
  :global([data-touch]) .updates button {
    min-height: var(--touch-row);
    font-size: var(--touch-text);
  }
</style>
