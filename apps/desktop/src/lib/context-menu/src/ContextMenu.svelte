<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { backOut, cubicOut } from 'svelte/easing'
  import { Caps } from '../../keytip/src/api'
  import {
    stepped,
    type Spelling,
    spelled,
    overlays,
    viewport,
    DIVIDER,
    menu,
    trim,
    type MenuEntry,
    type MenuItem,
    Submenu,
  } from '../../ui-kit/src/api'
  import { released, shortcutPassesBy } from './menu-release'
  import { spendClick } from '../../ui-controls/src/api'
  import { pullsAway } from '../../ui-controls/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { ran } from '../../usage/src/api'
  import { dur, fade, fly, LAYER, scale } from '../../platform/src/api'

  let element = $state<HTMLDivElement>()
  let position = $state({ x: 0, y: 0 })
  let above = $state(false)
  const sheet = $derived(viewport.touch && !menu.near)
  const callout = $derived(viewport.touch && menu.near)
  const entries = $derived.by((): MenuEntry[] => {
    if (!viewport.touch) return menu.items
    const danger = menu.items.filter((item) => item?.danger)
    const rest = menu.items.filter((item) => !item?.danger)
    return trim([...rest, DIVIDER, ...danger])
  })
  interface Side {
    items: MenuEntry[]
    from: number
    title: string
  }
  let sides = $state<Side[]>([])
  const aims: Submenu<number>[] = []
  let asking = 0
  let entering: { level: number; keys: boolean } | null = null
  const itemsOf = (level: number): MenuEntry[] => (level === 0 ? entries : (sides[level - 1]?.items ?? []))
  const holderOf = (level: number) => element?.querySelector<HTMLElement>(`[data-level="${level}"]`) ?? null
  const panelOf = (level: number) => holderOf(level + 1)?.parentElement ?? null
  const focusFirst = (level: number) =>
    holderOf(level)?.querySelector<HTMLElement>('.orden-row:not(:disabled)')?.focus()
  const rowAt = (level: number, index: number) =>
    holderOf(level)?.querySelector<HTMLElement>(`:scope > [data-at="${index}"]`) ?? null
  function aimOf(level: number): Submenu<number> {
    aims[level] ??= new Submenu<number>(
      (index) => {
        if (index === null) shut(level)
        else void openSide(level, index)
      },
      () => panelOf(level)?.getBoundingClientRect(),
    )
    return aims[level]
  }
  function shut(level: number) {
    if (sides.length > level) sides = sides.slice(0, level)
    for (const [at, aim] of aims.entries()) if (at >= level) aim.reset()
  }
  function back(level: number) {
    const from = sides[level]?.from
    const had = !!panelOf(level)?.contains(document.activeElement)
    shut(level)
    if (had && from !== undefined) rowAt(level, from)?.focus()
  }
  async function openSide(level: number, index: number) {
    const item = itemsOf(level)[index]
    if (!item?.more || item.disabled) return
    const asked = ++asking
    const rows = trim(await item.more())
    if (asked !== asking || !menu.open || itemsOf(level)[index] !== item) return
    const pressed = entering?.level === level ? entering : null
    entering = null
    if (!rows.length) {
      shut(level)
      return
    }
    sides = [...sides.slice(0, level), { items: rows, from: index, title: item.label }]
    for (const [at, aim] of aims.entries()) if (at > level) aim.reset()
    if (!pressed?.keys) return
    await tick()
    focusFirst(level + 1)
  }
  function enter(level: number, index: number, keys: boolean) {
    const aim = aimOf(level)
    if (aim.open === index && sides[level]?.from === index) {
      if (keys) focusFirst(level + 1)
      return
    }
    entering = { level, keys }
    aim.now(index)
  }
  function hovered(level: number, index: number, item: MenuItem, event: PointerEvent) {
    if (viewport.touch || event.pointerType === 'touch') return
    if (level === 0 && menu.keepFocus && !item.disabled) menu.lit = index
    aimOf(level).hover(item.more && !item.disabled ? index : null, { x: event.clientX, y: event.clientY })
  }
  function stayIn(level: number) {
    for (const [at, aim] of aims.entries()) if (at < level) aim.stay()
  }
  function left() {
    for (const aim of aims) aim.leave()
  }
  $effect(() => {
    if (menu.which) untrack(() => shut(0))
  })
  function place(node: HTMLElement, level: number) {
    const from = sides[level - 1]?.from
    const row = from === undefined ? null : rowAt(level - 1, from)
    const parent = level === 1 ? element : panelOf(level - 2)
    if (!row || !parent || !element) return
    const at = row.getBoundingClientRect()
    const edge = parent.getBoundingClientRect()
    const home = element.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = node
    const gap = 2
    const right = edge.right + gap
    const x = right + width > window.innerWidth - 8 ? Math.max(8, edge.left - gap - width) : right
    const lift = node.querySelector<HTMLElement>('.orden-row')?.offsetTop ?? 0
    const y = Math.max(8, Math.min(at.top - lift, window.innerHeight - height - 8))
    node.style.left = `${x - home.left - element.clientLeft}px`
    node.style.top = `${y - home.top - element.clientTop}px`
  }
  function layer(node: HTMLElement, level: number) {
    const from = sides[level - 1]?.from
    const row = from === undefined ? null : rowAt(level - 1, from)
    return {
      destroy: overlays.show(
        () => back(level - 1),
        () => [node, row],
        null,
      ),
    }
  }
  function insets(node: HTMLElement) {
    const style = getComputedStyle(node)
    const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
    return {
      top: px('--inset-top'),
      right: px('--inset-right'),
      bottom: px('--inset-bottom'),
      left: px('--inset-left'),
    }
  }
  $effect(() =>
    menu.open
      ? overlays.show(
          () => menu.hide(),
          () => [element],
          menu.opener ?? undefined,
        )
      : undefined,
  )
  $effect(() => {
    if (!menu.open || !element || sheet) return
    const { width, height } = element.getBoundingClientRect()
    if (!callout) {
      above = false
      const y = menu.up ? menu.y - element.offsetHeight : menu.y
      position = {
        x: Math.max(8, Math.min(menu.x, window.innerWidth - width - 8)),
        y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
      }
      return
    }
    const { offsetWidth: full, offsetHeight: tall } = element
    const seen = window.visualViewport
    const inset = insets(element)
    const left = (seen?.offsetLeft ?? 0) + inset.left + 8
    const right = (seen ? seen.offsetLeft + seen.width : window.innerWidth) - inset.right - 8
    const top = (seen?.offsetTop ?? 0) + inset.top + 8
    const bottom = (seen ? seen.offsetTop + seen.height : window.innerHeight) - inset.bottom - 8
    const clear = 16
    above = menu.y - clear - tall >= top
    position = {
      x: Math.max(left, Math.min(menu.x - full / 2, right - full)),
      y: above ? menu.y - clear - tall : Math.min(menu.y + clear, bottom - tall),
    }
  })
  $effect(() => {
    const seen = window.visualViewport
    if (!menu.open || !viewport.touch || !seen) return
    const hide = () => menu.hide()
    seen.addEventListener('resize', hide)
    seen.addEventListener('scroll', hide)
    return () => {
      seen.removeEventListener('resize', hide)
      seen.removeEventListener('scroll', hide)
    }
  })
  $effect(() => {
    if (!menu.which || menu.keepFocus || !element || viewport.touch) return
    const first = menu.keys ? element.querySelector<HTMLElement>('.orden-row:not(:disabled)') : element
    if (first && document.activeElement !== first) first.focus()
  })
  function arrive(node: Element) {
    if (sheet) return fly(node, { y: 40, duration: dur(220), easing: cubicOut })
    return scale(node, { duration: dur(120), start: 0.96, easing: cubicOut })
  }
  function showMore(item: MenuItem, row: Element) {
    const more = item.more
    if (!more) return
    const box = row.getBoundingClientRect()
    void more().then((rows) => {
      const at = new MouseEvent('contextmenu', { clientX: box.right, clientY: box.top })
      menu.show(at, rows, { title: item.label, sub: true })
    })
  }
  function choose(level: number, index: number, item: MenuItem, event: MouseEvent) {
    if (item.more) {
      event.stopPropagation()
      if (viewport.touch) showMore(item, event.currentTarget as Element)
      else enter(level, index, event.detail === 0)
      return
    }
    if (item.keep) event.stopPropagation()
    else menu.hide()
    ran(item.command, 'menu')
    item.run()
  }
  function onPress(event: PointerEvent) {
    if ((event.buttons & (event.buttons - 1)) === 0) menu.heldAt = null
  }
  function onRelease(event: PointerEvent) {
    const from = menu.heldAt
    menu.heldAt = null
    if (!from || !menu.open || !element || event.pointerType !== 'mouse') return
    const there = document.elementFromPoint(event.clientX, event.clientY)
    const row = there?.closest<HTMLButtonElement>('[role="menuitem"]')
    const on = row && element.contains(row) && !row.disabled ? row : null
    const under = on ? 'row' : there && element.contains(there) ? 'menu' : 'outside'
    const said = released(from, { x: event.clientX, y: event.clientY }, under)
    if (said === 'stay') return
    if (said === 'choose') on?.click()
    else menu.hide()
    spendClick(event, true)
  }
  let spelling: Spelling = { typed: '', typedAt: 0 }
  $effect(() => {
    if (menu.open) spelling = { typed: '', typedAt: 0 }
  })
  function onKey(event: KeyboardEvent) {
    const on = document.activeElement
    const holder = (on instanceof Element ? on.closest<HTMLElement>('[data-level]') : null) ?? holderOf(0)
    const level = Number(holder?.dataset.level ?? 0)
    const list = [...(holder?.querySelectorAll<HTMLElement>(':scope > .orden-row:not(:disabled)') ?? [])]
    if (!list.length) return
    const at = list.findIndex((row) => row === on)
    const standing = list[at]
    const item = itemsOf(level)[Number(standing?.dataset.at)]
    if (standing && item?.more && event.key === 'ArrowRight') {
      event.preventDefault()
      if (viewport.touch) showMore(item, standing)
      else enter(level, Number(standing.dataset.at), true)
      return
    }
    if (level > 0 && event.key === 'ArrowLeft') {
      event.preventDefault()
      back(level - 1)
      return
    }
    const moved = stepped(event.key, at < 0 ? null : at, list.length, true)
    const landed = moved === null ? undefined : list[moved]
    if (landed) {
      event.preventDefault()
      landed.focus()
      return
    }
    if (event.key === ' ' && at >= 0) {
      event.preventDefault()
      list[at]?.click()
      return
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const names = list.map((row) => row.textContent)
      const { typed, typedAt, found } = spelled(spelling, event.key, event.timeStamp, names)
      spelling = { typed, typedAt }
      if (found >= 0) {
        event.preventDefault()
        list[found]?.focus()
      }
    }
  }
</script>

<svelte:window
  onresize={() => menu.hide()}
  onkeydowncapture={(event: KeyboardEvent) => {
    if (menu.open && shortcutPassesBy(event)) menu.hide()
  }}
  onpointerdowncapture={onPress}
  onpointerupcapture={onRelease}
/>

{#if menu.open}
  {#if viewport.touch}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div
      class="orden-scrim scrim"
      class:is-clear={!sheet}
      transition:fade={{ duration: dur(130) }}
      onclick={() => menu.hide()}
    ></div>
  {/if}

  <div
    bind:this={element}
    class="orden-layer orden-host menu"
    class:touch={viewport.touch}
    class:sheet
    class:above
    style:left={sheet ? undefined : `${position.x}px`}
    style:top={sheet ? undefined : `${position.y}px`}
    transition:arrive
    data-lands={menu.keys ? undefined : ''}
    use:trap={!menu.keepFocus}
    use:pullsAway={sheet ? () => menu.hide() : null}
    onkeydown={onKey}
    role="menu"
    tabindex="-1"
    aria-label={menu.title ?? 'Menu'}
    onpointerleave={left}
  >
    {#if sheet}
      <div class="grip" aria-hidden="true"></div>
      {#if menu.title}<p class="title">{menu.title}</p>{/if}
    {/if}

    <div class="rows" data-level="0">
      {@render rowsOf(entries, 0)}
    </div>
    {#each sides as side, at (side)}
      <div
        class="orden-layer side"
        role="menu"
        tabindex="-1"
        aria-label={side.title}
        use:place={at + 1}
        use:layer={at + 1}
        onpointermove={() => stayIn(at + 1)}
      >
        <div class="rows" data-level={at + 1}>
          {@render rowsOf(side.items, at + 1)}
        </div>
      </div>
    {/each}
  </div>
{/if}

{#snippet rowsOf(items: MenuEntry[], level: number)}
  {@const marked = items.some((item) => item?.icon)}
  {#each items as item, index (index)}
    {#if item === null}
      <hr />
    {:else}
      {@const opened = !!item.more && sides[level]?.from === index}
      <button
        class="orden-row"
        role="menuitem"
        class:danger={item.danger}
        class:red={item.red}
        class:lit={(level === 0 && index === menu.lit) || opened}
        disabled={item.disabled}
        data-at={index}
        aria-haspopup={item.more ? 'menu' : undefined}
        aria-expanded={item.more ? opened : undefined}
        onclick={(event) => choose(level, index, item, event)}
        onmousedown={(event) => menu.keepFocus && event.preventDefault()}
        onpointermove={(event) => hovered(level, index, item, event)}
      >
        {#if item.icon}
          {#key item.keep ? item.icon : null}
            <svg
              class="mark"
              viewBox="0 0 24 24"
              aria-hidden="true"
              style:color={item.tint}
              in:scale={{ duration: LAYER.rise, start: 0.5, easing: backOut }}
            >
              {#each item.icon as [tag, attrs], at (at)}
                <svelte:element this={tag} {...attrs} />
              {/each}
            </svg>
          {/key}
        {:else if item.dot}
          <span class="mark spot" aria-hidden="true"><span class="dot" style:background={item.dot}></span></span>
        {:else if marked}
          <span class="mark" aria-hidden="true"></span>
        {/if}
        {#if item.icon && item.dot}<span class="dot" style:background={item.dot} aria-hidden="true"></span>{/if}
        {#if item.detail}
          <span class="orden-row-label told">{item.label}<small class="detail">{item.detail}</small></span>
        {:else}
          <span class="orden-row-label">{item.label}</span>
        {/if}
        {#if item.checked}<span class="tick">✓</span>{/if}
        {#if item.hint && !viewport.touch}<Caps shown={item.hint} />{/if}
        {#if item.more}
          <span class="more" data-more aria-hidden="true">
            <svg viewBox="0 0 16 16"><path d="M6 3.5l4.5 4.5L6 12.5" /></svg>
          </span>
        {/if}
      </button>
    {/if}
  {/each}
{/snippet}

<style>
  .menu {
    position: fixed;
    z-index: var(--z-menu);
    min-width: 11rem;
    padding: var(--space-1);
    transform-origin: top left;
    max-height: calc(100dvh - 16px);
    display: flex;
    flex-direction: column;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .menu:not(.sheet) > .rows {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  button {
    color: var(--text);
    white-space: nowrap;
  }
  button.danger:hover:not(:disabled) {
    background: var(--danger-soft);
    color: var(--danger);
  }
  button:disabled {
    color: var(--muted);
  }
  button.lit,
  button:focus:not(:disabled) {
    background: var(--surface-hover);
    color: var(--item-hover-text-color);
  }
  button.red:not(:disabled),
  button.red:not(:disabled) .mark {
    color: var(--danger);
  }
  .more {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--row-height-sm);
    height: var(--row-height-sm);
    margin-inline: var(--space-2) calc(-1 * var(--space-1));
    border-radius: var(--radius-sm);
    color: var(--muted);
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .lit .more {
    color: var(--text);
  }
  .side {
    position: absolute;
    min-width: 11rem;
    max-height: calc(100dvh - 16px);
    padding: var(--space-1);
    display: flex;
    flex-direction: column;
  }
  .side > .rows {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    margin-inline-end: var(--space-2);
    border-radius: 50%;
  }
  .spot {
    display: grid;
    place-items: center;
  }
  .spot .dot {
    width: 10px;
    height: 10px;
    margin: 0;
  }
  .told {
    display: flex;
    flex-direction: column;
    padding-block: var(--space-1);
  }
  .detail {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
  }
  .more svg {
    width: var(--icon-sm);
    height: var(--icon-sm);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .mark {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    margin-inline-end: var(--space-2);
    color: var(--muted);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .tick {
    flex: none;
    margin-inline-start: var(--space-3);
    font-size: var(--text-sm);
    color: var(--accent);
  }
  hr {
    margin: var(--space-1);
    border: none;
    border-top: 1px solid var(--line);
  }
  .scrim {
    --scrim-z: var(--z-menu);
    --scrim-ink: 55%;
    --scrim-blur: 2px;
    touch-action: none;
  }
  .touch {
    z-index: var(--z-menu);
  }
  .touch button.danger:not(:disabled) {
    color: var(--danger);
  }
  .touch button.danger:active:not(:disabled) {
    background: var(--danger-soft);
  }
  .touch hr {
    margin: var(--space-1) var(--space-3);
  }
  .touch:not(.sheet) {
    min-width: 12rem;
    max-width: calc(100vw - 16px);
    transform-origin: top center;
  }
  .touch.above {
    transform-origin: bottom center;
  }
  .sheet {
    top: auto;
    left: 0;
    right: 0;
    bottom: var(--keyboard, 0px);
    min-width: 0;
    display: flex;
    flex-direction: column;
    max-height: min(72dvh, calc(100dvh - var(--keyboard, 0px) - var(--space-5)));
    padding: 0 0 var(--touch-bottom);
    border: none;
    border-top: 1px solid var(--line-strong);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    box-shadow: none;
  }
  .grip {
    flex: none;
    width: 36px;
    height: 4px;
    margin: 8px auto 2px;
    border-radius: 2px;
    background: var(--line-strong);
  }
  .title {
    flex: none;
    margin: 0;
    padding: var(--space-2) var(--row-pad) var(--space-1);
    font-family: var(--font-ui);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sheet .rows {
    flex: 1;
    min-height: 0;
    padding: var(--space-1) max(var(--space-2), var(--inset-right)) var(--space-2)
      max(var(--space-2), var(--inset-left));
    overflow-y: auto;
    overscroll-behavior: contain;
  }
</style>
