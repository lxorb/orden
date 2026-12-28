<script lang="ts">
  import { quietly } from '../../platform/src/api'
  import { onMount } from 'svelte'
  import { LongList } from '../../windows/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { viewport } from '../../ui-kit/src/api'
  import { emojiData, type EmojiData, findEmoji } from './data'
  import { emojiRecent } from './recent.svelte'
  import { inTone, type Tone, TONES } from './tones'

  const { onpick }: { onpick: (emoji: string) => void } = $props()
  const CELL = viewport.touch ? 48 : 34
  let wide = $state(0)
  const ACROSS = $derived(viewport.touch ? Math.max(6, Math.floor((wide - 16) / CELL)) : 8)
  let data = $state.raw<EmojiData | null>(null)
  let failed = $state(false)
  let query = $state('')
  let lit = $state(0)
  let field = $state<HTMLInputElement>()
  let toning = $state(false)
  onMount(() => {
    if (!viewport.touch) field?.focus()
    emojiData().then(
      (got) => (data = got),
      (error: unknown) => {
        quietly(error)
        failed = true
      },
    )
  })
  type Row = { head: string } | { cells: string[] }
  const cells = $derived.by((): string[] => {
    if (!data) return []
    if (query.trim()) return findEmoji(data, query)
    return [...emojiRecent.list, ...data.groups.flatMap((group) => group.emojis)]
  })
  const rows = $derived.by((): Row[] => {
    if (!data) return []
    const runs = (list: readonly string[]): Row[] => {
      const out: Row[] = []
      for (let from = 0; from < list.length; from += ACROSS) {
        out.push({ cells: list.slice(from, from + ACROSS) })
      }
      return out
    }
    if (query.trim()) return runs(cells)
    return [
      ...(emojiRecent.list.length ? runs(emojiRecent.list) : []),
      ...data.groups.flatMap((group) => [{ head: group.label }, ...runs(group.emojis)]),
    ]
  })
  const long = new LongList({ items: () => rows, key: (_, at) => String(at), height: () => CELL })
  const words = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, string>()
    for (const entry of data?.entries ?? []) map.set(entry.name, entry.words)
    return map
  })
  const toned = (emoji: string) => (data ? inTone(emoji, emojiRecent.tone, data.toned) : emoji)
  function pick(emoji: string) {
    const chosen = toned(emoji)
    emojiRecent.add(chosen)
    onpick(chosen)
  }
  function rowOf(index: number): number {
    const emoji = cells[index]
    return rows.findIndex((row) => 'cells' in row && emoji !== undefined && row.cells.includes(emoji))
  }
  function onKey(event: KeyboardEvent) {
    if (!cells.length) return
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: ACROSS,
      ArrowUp: -ACROSS,
    }
    const by = step[event.key]
    if (by !== undefined) {
      if (Math.abs(by) === 1 && query) return
      event.preventDefault()
      lit = Math.min(cells.length - 1, Math.max(0, lit + by))
      long.reach(rowOf(lit))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const emoji = cells[lit]
      if (emoji) pick(emoji)
    }
  }
</script>

<div class="picker" class:touch={viewport.touch} style:--cell="{CELL}px" style:--across={ACROSS}>
  <div class="bar">
    <label class="orden-field">
      <input
        bind:this={field}
        bind:value={query}
        type="search"
        aria-label="Search"
        placeholder="Search"
        onkeydown={onKey}
        oninput={() => (lit = 0)}
      />
    </label>
    <button
      type="button"
      class="orden-glyph tone"
      aria-label="Skin tone"
      title="Skin tone"
      aria-expanded={toning}
      onclick={() => (toning = !toning)}>{inTone('👋', emojiRecent.tone, new Set(['👋']))}</button
    >
  </div>
  {#if toning}
    <div class="tones" role="radiogroup" aria-label="Skin tone">
      {#each TONES as _, tone (tone)}
        <button
          type="button"
          class="cell"
          role="radio"
          aria-checked={emojiRecent.tone === tone}
          aria-label={inTone('👋', tone as Tone, new Set(['👋']))}
          class:on={emojiRecent.tone === tone}
          onclick={() => {
            emojiRecent.setTone(tone as Tone)
            toning = false
            if (!viewport.touch) field?.focus()
          }}>{inTone('👋', tone as Tone, new Set(['👋']))}</button
        >
      {/each}
    </div>
  {/if}
  <div class="grid" bind:clientWidth={wide}>
    {#if failed}
      <p class="empty">That set is not here</p>
    {:else if !data}
      <p class="empty">Loading…</p>
    {:else if !cells.length}
      <div class="empty orden-nothing">
        <Mascot mood="shrug" size={24} />
        <p>Nothing found</p>
      </div>
    {:else}
      <div class="rows" {@attach long.follow} style:padding-block="{long.above}px {long.below}px">
        {#each long.drawn as { item, key, row } (key)}
          {#if 'head' in item}
            <p class="head">{item.head}</p>
          {:else}
            <div {...row} class="row">
              {#each item.cells as emoji (emoji)}
                <button
                  type="button"
                  class="cell"
                  class:lit={cells[lit] === emoji}
                  title={words.get(emoji) ?? emoji}
                  aria-label={words.get(emoji) ?? emoji}
                  onclick={() => pick(emoji)}>{toned(emoji)}</button
                >
              {/each}
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .picker {
    width: min(316px, 100%);
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .picker.touch {
    width: 100%;
  }
  .bar {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-2);
  }
  .touch .grid {
    height: clamp(9rem, 100dvh - var(--keyboard) - 15rem, 22rem);
  }
  .touch .cell {
    font-size: var(--touch-icon);
  }
  .touch .head {
    display: flex;
    align-items: flex-end;
    padding: 0 0 var(--space-2);
    font-size: var(--text-sm);
  }
  .tone {
    font-size: 18px;
  }
  .tones {
    display: flex;
    justify-content: space-between;
    padding: 0 var(--space-2) var(--space-2);
  }
  .grid {
    height: 280px;
    overflow-y: auto;
    padding: 0 var(--space-2) var(--space-2);
  }
  .rows {
    position: relative;
  }
  .row {
    display: grid;
    grid-template-columns: repeat(var(--across), 1fr);
    height: var(--cell);
  }
  .head {
    height: var(--cell);
    margin: 0;
    padding-top: var(--space-3);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
  .cell {
    display: grid;
    place-items: center;
    width: var(--cell);
    height: var(--cell);
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    font-size: 22px;
    line-height: 1;
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-spring);
  }
  @media (hover: hover) {
    .cell:hover {
      background: var(--surface-hover);
      transform: scale(1.12);
    }
  }
  .cell:active {
    transform: scale(0.94);
  }
  .cell.lit,
  .cell.on {
    background: var(--accent-soft);
  }
  .empty {
    margin: var(--space-4) 0;
    color: var(--muted);
    text-align: center;
    font-size: var(--text-sm);
  }
</style>
