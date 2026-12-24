<script lang="ts">
  import { account } from '../../accounts/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { ACCENTS } from '../../theme/src/api'
  import {
    brandIcon,
    BRANDS,
    EMOJI_OUTLINE,
    type IconEntry,
    inOneColour,
    layer,
    rankIcons,
    readIcon,
    sameIcon,
    SITE_ICONS,
    siteBrand,
    siteOfIcon,
    takesTint,
    viewport,
    writtenIcon,
  } from '../../ui-kit/src/api'
  import { Icon, iconLibrary } from '../../glyphs/src/api'
  import { TickBox, trap } from '../../ui-controls/src/api'
  import { iconChoice, type IconTarget } from './icon-choice.svelte'
  import { offersPlain, tintOf, wear, wornBy } from './icon-target'
  import {
    iconRecent,
    keptSitePicture,
    LATER_SETS,
    mergeSets,
    PICKER_SETS,
    pickerCredit,
    refreshSites,
    siteMasks,
  } from '../../icons/src/api'
  import { fade, LAYER, scale } from '../../platform/src/api'
  import { sayNotice } from '@orden/contracts'
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'

  const POINTER_CELL = 38
  const TOUCH_CELL = 48
  const MARGIN = 2
  const FOUND = 300
  const SITE_ROWS = 2
  let query = $state('')
  let scroller = $state<HTMLElement>()
  let box = $state<DOMRectReadOnly>()
  let height = $state(0)
  let top = $state(0)
  let at = $state(0)
  let walked = $state(false)
  let tint = $state<string | null>(null)
  let outlined = $state(false)
  const cell = $derived(viewport.touch ? TOUCH_CELL : POINTER_CELL)
  const target = $derived(iconChoice.target)
  let wanted = $state(false)
  const worn = $derived(target === null ? null : wornBy(target))
  const twins = $derived(outlined ? (iconLibrary.loaded[EMOJI_OUTLINE] ?? null) : null)
  let masks = $state<Record<string, string | null>>({})
  const brands = $derived(outlined ? (iconLibrary.loaded[BRANDS] ?? null) : null)
  const brandOf = (site: string): string | null => {
    const slug = siteBrand(`https://${site}`)
    return slug && brands?.shape(slug) ? brandIcon(slug) : null
  }
  const variant = (name: string): string => {
    const site = siteOfIcon(name)
    if (site !== null) return outlined ? (brandOf(site) ?? masks[site] ?? name) : name
    const twin = twins?.twin?.(name)
    return twin ? writtenIcon(EMOJI_OUTLINE, twin) : name
  }
  const shows = (name: string): boolean => !outlined || inOneColour(readIcon(variant(name)))
  const asks = $derived(query.trim() !== '')
  const pending = $derived(PICKER_SETS.some((id) => (asks || !LATER_SETS.has(id)) && iconLibrary.loading(id)))
  const absent = $derived(PICKER_SETS.every((id) => iconLibrary.absent[id]))
  const held = $derived.by(() => {
    if (pending || absent) return null
    const parts = PICKER_SETS.flatMap((id) => {
      const one = iconLibrary.loaded[id]
      return one ? [{ id, held: one }] : []
    })
    return parts.length ? mergeSets(parts) : null
  })
  const signedIn = $derived(account.me !== null)
  const offered = $derived(target !== null && offersPlain(target))
  const siteSet = $derived.by(() => {
    const set = signedIn ? iconLibrary.loaded[SITE_ICONS] : undefined
    return set && !set.unoffered ? set : null
  })
  const sites = $derived<IconEntry[]>(
    (siteSet?.entries ?? []).map((one) => ({ ...one, name: writtenIcon(SITE_ICONS, one.name) })),
  )
  const columns = $derived(Math.max(1, Math.floor((box?.width ?? cell * 8) / cell)))
  const nearSites = $derived(sites.slice(0, columns * SITE_ROWS).map((one) => one.name))
  const cells = $derived.by(() => {
    if (!held) return []
    if (query) return rankIcons([...sites, ...held.entries], query, FOUND).filter(shows)
    return [...nearSites, ...held.entries.map((one) => one.name)].filter(shows)
  })
  type Row = { head: string } | { names: string[] } | { note: string }
  const rows = $derived.by((): Row[] => {
    if (!held) return []
    const runs = (names: readonly string[]): Row[] => {
      const out: Row[] = []
      for (let from = 0; from < names.length; from += columns) {
        out.push({ names: names.slice(from, from + columns) })
      }
      return out
    }
    if (query || !held.groups.length) return runs(cells)
    const near = nearSites.length ? runs(nearSites.filter(shows)) : [{ note: 'Sites you visit will appear here' }]
    const web: Row[] = siteSet ? [{ head: 'Web icons' }, ...near] : []
    return [...web, ...held.groups.flatMap((group) => [{ head: group.label }, ...runs(group.names.filter(shows))])]
  })
  const words = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, string>()
    for (const entry of held?.entries ?? []) map.set(entry.name, entry.words)
    for (const entry of sites) map.set(entry.name, entry.words)
    return map
  })
  const rowOf = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, number>()
    rows.forEach((row, index) => {
      if ('names' in row) for (const name of row.names) map.set(name, index)
    })
    return map
  })
  const shown = $derived({
    from: Math.max(0, Math.floor(top / cell) - MARGIN),
    to: Math.min(rows.length, Math.ceil((top + height) / cell) + MARGIN),
  })
  function toFirst() {
    at = 0
    walked = false
  }
  $effect(() => {
    if (target) untrack(() => startOn(target))
  })
  function startOn(asked: IconTarget) {
    const wears = readIcon(wornBy(asked))
    const set = iconLibrary.setFor(wears)
    wanted = set !== null && LATER_SETS.has(set)
    if (set === EMOJI_OUTLINE) outlined = true
    else if (wears?.kind === 'emoji') outlined = false
    query = ''
    top = 0
    tint = tintOf(asked)
    toFirst()
    if (iconLibrary.loaded[SITE_ICONS]) refreshSites()
  }
  $effect(() => {
    if (!target) return
    for (const id of PICKER_SETS) if (wanted || asks || !LATER_SETS.has(id)) iconLibrary.load(id)
    if (signedIn) iconLibrary.load(SITE_ICONS)
    if (outlined) iconLibrary.load(EMOJI_OUTLINE)
    if (outlined && signedIn) iconLibrary.load(BRANDS)
  })
  $effect(() => {
    if (!outlined || !brands || !siteSet) return
    const asked = query ? rankIcons(sites, query, FOUND) : nearSites
    const missing = asked.flatMap((name) => {
      const site = siteOfIcon(name)
      return site === null || brandOf(site) !== null || untrack(() => site in masks) ? [] : [site]
    })
    if (!missing.length) return
    untrack(() => (masks = { ...masks, ...Object.fromEntries(missing.map((site) => [site, null])) }))
    void siteMasks().then(async ({ keptSiteMask }) => {
      for (const site of missing) {
        const made = await keptSiteMask(site)
        masks = { ...masks, [site]: made }
      }
    })
  })
  $effect(() => {
    if (!wanted && held && height && top + height * 2 >= rows.length * cell) wanted = true
  })
  $effect(() => layer(target !== null, () => iconChoice.close()))
  function chose(said: string | null) {
    const asked = target
    if (!asked) return
    const site = siteOfIcon(said)
    iconChoice.close()
    if (site === null) {
      wear(asked, said, takesTint(readIcon(said)) ? tint : null)
      iconRecent.add(said)
      return
    }
    void keptSitePicture(site).then((kept) => {
      if (kept === null) {
        sayNotice('That web icon could not be kept.')
        return
      }
      wear(asked, kept, null)
      iconRecent.add(kept)
    })
  }
  function paint(colour: string | null) {
    tint = colour
    if (target && takesTint(readIcon(worn))) wear(target, worn, colour)
  }
  function onKey(event: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }
    const step = steps[event.key]
    if (step !== undefined && cells.length) {
      event.preventDefault()
      if (walked) at = Math.min(cells.length - 1, Math.max(0, at + step))
      walked = true
      reach(cells[at])
      return
    }
    const here = cells[at]
    if (event.key === 'Enter' && here !== undefined) {
      event.preventDefault()
      chose(variant(here))
    }
  }
  function reach(name: string | undefined) {
    const row = name === undefined ? undefined : rowOf.get(name)
    if (row === undefined || !scroller) return
    const start = row * cell
    if (start < scroller.scrollTop) scroller.scrollTop = start
    else if (start + cell > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTop = start + cell - scroller.clientHeight
    }
  }
</script>

{#snippet choice(icon: string, label: string, here = false)}
  <button
    type="button"
    class="cell"
    title={label}
    aria-label={label}
    class:active={sameIcon(icon, worn)}
    class:at={here}
    onclick={() => chose(icon)}
  >
    <span class="glyph"><Icon icon={readIcon(icon)} {tint} /></span>
  </button>
{/snippet}

{#if target}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="orden-scrim scrim" transition:fade={{ duration: LAYER.fade }} onclick={() => iconChoice.close()}></div>

  <div
    class="orden-screen sheet"
    use:trap
    role="dialog"
    aria-modal="true"
    aria-label="Choose an icon"
    style:--cell="{cell}px"
    style:--columns={columns}
    transition:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
  >
    <input
      class="orden-field"
      bind:value={query}
      oninput={toFirst}
      onkeydown={onKey}
      placeholder="Search icons - work, journal, money…"
      aria-label="Search icons"
      spellcheck="false"
      autocapitalize="off"
      autocorrect="off"
    />

    {#if !iconLibrary.absent[EMOJI_OUTLINE]}
      <TickBox label="One colour" checked={outlined} onchange={(on: boolean) => (outlined = on)} />
    {/if}

    {#if iconRecent.list.length}
      <div class="recent">
        {#each iconRecent.list as one (one)}
          {@const kind = readIcon(one)?.kind}
          {@render choice(one, kind === 'picture' || kind === 'mask' ? 'Web icon' : one)}
        {/each}
      </div>
    {/if}

    <div
      class="grid"
      bind:this={scroller}
      bind:contentRect={box}
      bind:clientHeight={height}
      onscroll={() => (top = scroller?.scrollTop ?? 0)}
    >
      {#if absent}
        <p class="empty">That set is not here</p>
      {:else if !held}
        <p class="empty">Loading…</p>
      {:else if !cells.length}
        <div class="empty found">
          <Mascot mood="shrug" size={24} />
          <p>Nothing found</p>
        </div>
      {:else}
        <div class="tall" style:height="{rows.length * cell}px">
          {#each rows.slice(shown.from, shown.to) as row, index (shown.from + index)}
            <div class="row" style:top="{(shown.from + index) * cell}px">
              {#if 'head' in row}
                <span class="head">{row.head}</span>
              {:else if 'note' in row}
                <span class="note">{row.note}</span>
              {:else}
                {#each row.names as written (written)}
                  {@render choice(variant(written), words.get(written) ?? written, walked && cells[at] === written)}
                {/each}
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>

    {#if target.kind !== 'pass'}
      <div class="tints" role="group" aria-label="Colour">
        {#each [{ id: null, name: 'Plain', dark: null }, ...ACCENTS] as { id, name, dark } (id)}
          <button
            type="button"
            class="tint"
            class:plain={id === null}
            aria-label={name}
            aria-pressed={tint === id}
            class:on={tint === id}
            style:--dot={dark}
            onclick={() => paint(id)}
          ></button>
        {/each}
      </div>
    {/if}

    <div class="ends">
      {#if offered}
        <button class="clear" onclick={() => chose(null)}>
          {target.kind === 'space' ? 'Use the first letter instead' : 'Use the plain mark instead'}
        </button>
      {/if}
      {#if target.kind !== 'pass' && (worn !== null || tint !== null)}
        <button class="clear" onclick={() => chose(null)}>Remove icon</button>
      {/if}
    </div>

    <p class="credit">{pickerCredit()}</p>
  </div>
{/if}

<style>
  .sheet {
    --screen-width: var(--screen-sheet);
    z-index: var(--z-sheet);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
  }
  .sheet > * {
    flex: none;
  }
  .sheet > .grid {
    flex: 0 1 auto;
    min-height: 0;
    max-height: 46vh;
    margin-inline: calc(-1 * var(--space-4));
    padding-inline: var(--space-4);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .tall,
  .recent {
    width: calc(var(--columns) * var(--cell));
    max-width: 100%;
    margin-inline: auto;
  }
  .tall {
    position: relative;
  }
  .row {
    position: absolute;
    inset-inline: 0;
    height: var(--cell);
    display: flex;
    align-items: center;
  }
  .head,
  .note {
    padding: 0 calc((var(--cell) - var(--icon-lg)) / 2);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .head {
    font-weight: var(--weight-strong);
  }
  .recent {
    display: flex;
    overflow: hidden;
  }
  .cell {
    width: var(--cell);
    height: var(--cell);
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted-strong);
    transition:
      background var(--dur-instant) var(--ease-out),
      color var(--dur-instant) var(--ease-out);
  }
  .cell.at {
    box-shadow: inset 0 0 0 2px var(--accent);
    color: var(--text-strong);
  }
  @media (hover: hover) {
    .cell:hover {
      background: var(--accent-soft);
      color: var(--text-strong);
    }
  }
  .cell.active {
    background: var(--accent);
    color: var(--accent-ink);
  }
  .glyph {
    display: block;
    width: var(--icon-lg);
    height: var(--icon-lg);
    font-size: var(--icon-lg);
    stroke: currentColor;
    stroke-width: 1.8;
  }
  .empty,
  .credit {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .empty {
    padding: var(--space-5) 0;
    text-align: center;
    font-size: var(--text-sm);
  }
  .tints {
    display: flex;
    gap: 6px;
  }
  .tint {
    width: 18px;
    height: 18px;
    flex: none;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
    background: var(--dot);
  }
  .plain {
    background: var(--text);
  }
  .tint.on {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 3px var(--accent);
  }
  .ends {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .clear {
    padding: 6px 10px;
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .clear:hover {
    background: var(--surface-2);
    color: var(--text-strong);
  }
  :global([data-touch]) .sheet {
    padding-bottom: var(--touch-bottom);
  }
  .found {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
  }
  .found p {
    margin: 0;
  }
</style>
