<script lang="ts">
  import { protection } from '../../protect/src/api'
  import { Cross, layer, scrollbar } from '../../ui-kit/src/api'
  import { recovery } from './recovery.svelte'
  import { pageLock } from '../../page-lock/src/api'
  import { fade, forReader, LAYER, loadedFor, quietly } from '../../platform/src/api'
  import { Avatar } from '../../faces/src/api'
  import { workspace } from '../../workspace/src/api'
  import { versionText } from './versions'
  import { before, type Listed, listedOf, standing } from './updates'
  import { marked, type Block } from './marked'
  import { dayOf, doing, gist, timeOf } from './words'
  import { hearAsked, takeAsked } from './api'

  let { open = $bindable(false) }: { open?: boolean } = $props()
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
    if (open && shut) open = false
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
  async function textOf(one: Listed): Promise<{ text: string; blocks: Block[] } | null> {
    const standsAt = standing(listed, one)
    if (!standsAt) return null
    const prior = MARKS.has(one.kind) ? before(listed, one) : null
    const from = forReader(path ?? '')
    const was = prior ? versionText(prior, from).catch(quietly) : null
    const text = await versionText(standsAt, from)
    return { text, blocks: marked((await was) ?? null, text) }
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
  const restorable = $derived(!!shown?.text && pageLock.editable(workspace.active?.note))
  async function restore(text = shown?.text, tab = workspace.active) {
    if (!text || !tab?.path || !pageLock.editable(tab.note)) return
    if (await recovery.putBack(text, tab, () => void restore(text, tab))) open = false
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
  $effect(() => layer({ source: path === null ? 'names' : { path }, drawn: () => [view] }, open, () => (open = false)))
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
      <h2>Version history</h2>
      <span class="name orden-one-line">{workspace.active?.shown ?? ''}</span>
      {#if restorable}
        <button class="orden-button" onclick={() => void restore()}>Restore this version</button>
      {/if}
      <button class="orden-glyph shut" aria-label="Close" title="Close" onclick={() => (open = false)}>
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
                <button class:active={update === picked} onclick={() => (choice = keyOf(update))}>
                  {@render person(update)}
                  <span class="what">
                    <span class="said"><b>{update.who || 'Someone'}</b> {doing(update)}</span>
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

        <div class="page" use:scrollbar>
          {#if shown}
            <article>
              {#each shown.blocks as one, at (at)}
                {#if one.shape === 'gap'}
                  <div class="gap"></div>
                {:else}
                  <div class="block {one.shape}" data-level={one.level || undefined}>
                    {#each one.parts as part, index (index)}
                      {#if part.change === 'added'}<ins>{part.text}</ins>{:else if part.change === 'removed'}<del
                          >{part.text}</del
                        >{:else}{part.text}{/if}
                    {/each}
                  </div>
                {/if}
              {/each}
            </article>
          {:else if shown === null}
            <p class="empty">No saved text for this update.</p>
          {/if}
        </div>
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
    white-space: nowrap;
  }
  .name {
    flex: 1;
    color: var(--muted);
    font-size: var(--text-sm);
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
    transition: background var(--dur-fast) var(--ease-out);
  }
  .updates button:hover {
    background: var(--item-hover-bg-color);
  }
  .updates button:active {
    background: var(--press);
  }
  .updates button.active {
    background: var(--accent-soft);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .said {
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .said b {
    font-weight: var(--weight-strong);
    color: var(--text-strong);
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
  .page {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
  }
  article {
    max-width: var(--measure);
    margin: 0 auto;
    padding: var(--space-6) var(--space-6) var(--space-7);
    font-family: var(--font-content, var(--font-ui));
    font-size: var(--text-content);
    line-height: 1.7;
    color: var(--text);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .gap {
    height: 0.75em;
  }
  .block.heading {
    margin: 0.6em 0 0.2em;
    font-weight: 700;
    line-height: 1.3;
    color: var(--text-strong);
  }
  .block.heading[data-level='1'] {
    font-size: 2em;
  }
  .block.heading[data-level='2'] {
    font-size: 1.5em;
  }
  .block.heading[data-level='3'] {
    font-size: 1.25em;
  }
  .block.item {
    position: relative;
    padding-inline-start: 1.5em;
  }
  .block.item::before {
    content: '';
    position: absolute;
    inset-inline-start: 0.5em;
    top: 0.75em;
    width: 0.35em;
    height: 0.35em;
    border-radius: 50%;
    background: currentColor;
  }
  .block.quote {
    padding-inline-start: 1em;
    border-inline-start: 3px solid var(--line);
    color: var(--muted-strong);
  }
  .block.code {
    font-family: var(--font-mono);
    font-size: 0.85em;
    color: var(--muted-strong);
  }
  ins,
  del {
    border-radius: 3px;
    text-decoration-thickness: 1px;
  }
  ins {
    background: color-mix(in srgb, var(--success) 22%, transparent);
    color: var(--text-strong);
    text-decoration: none;
  }
  del {
    background: color-mix(in srgb, var(--danger) 14%, transparent);
    color: var(--danger);
    text-decoration: line-through;
  }
  :global([data-touch]) .view {
    inset: 0;
    border-radius: 0;
    padding-bottom: var(--touch-bottom);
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
