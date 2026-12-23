<script lang="ts">
  import Sun from './Sun.svelte'
  import { type Picked, sunHand } from './sun-hand'
  import { Dial } from './dial.svelte'
  import { growInto } from './grow'
  import { kindLines, offeredKinds, type NewKindRow, showOthers } from './new-kinds'
  import { kindOfLetter, letterIsOurs } from './new-kind-keys'
  import { countsOf, slotsOf } from './sun-slots'
  import { type Aim, escaped, RESTING, walked } from './sun-keys'
  import { INNER, quarterOf, REACH } from './sun-shape'
  import { overlays, viewport } from '../../ui-kit/src/api'
  import { isDesktop, stillness } from '../../platform/src/api'
  import { tabOverview, toggleTabOverview, workspace } from '../../workspace/src/api'

  const { paneId, chosenOn }: { paneId: string; chosenOn?: string } = $props()
  const LEFT_BEHIND = 600
  const UNASKED = { preventScroll: true, focusVisible: false }
  const kinds = $derived(offeredKinds())
  const slots = $derived(slotsOf(kindLines(kinds)))
  const counts = $derived(countsOf(slots))
  const dial = new Dial()
  const id = $props.id()
  const told = $derived.by(() => {
    if (dial.open === null) return undefined
    return dial.index === null ? `${id}-${dial.open}` : `${id}-${dial.open}-${dial.index}`
  })
  let element = $state<HTMLElement>()
  const hand = sunHand()
  let launching = $state(false)

  function choosing() {
    if (chosenOn !== undefined) workspace.chosenOn(chosenOn)
  }
  function placeOf(one: NewKindRow): [number, number] | null {
    for (const [slot, found] of slots.entries()) {
      const index = found.kinds.indexOf(one)
      if (index >= 0) return [slot, index]
    }
    return null
  }
  function optionElement(slot: number, index: number): Element | null {
    return element?.querySelector(`[data-slot="${slot}"] [data-index="${index}"]`) ?? null
  }
  function others(slot: number, index: number): boolean {
    const one = slots[slot]?.kinds[index]
    const anchor = optionElement(slot, index) ?? element?.querySelector(`[data-slot="${slot}"]`)
    return !!one && !!anchor && showOthers(one, anchor, paneId, choosing)
  }
  function cardOf(here: HTMLElement): HTMLElement | null {
    return here.closest('[data-pane]')?.querySelector<HTMLElement>(':scope > .card') ?? null
  }
  function leftBehind(): Promise<boolean> {
    const until = performance.now() + LEFT_BEHIND
    return new Promise((done) => {
      const look = () => {
        if (!element?.isConnected) done(true)
        else if (performance.now() > until) done(false)
        else requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  }
  async function launch(slot: number, index: number) {
    const one = slots[slot]?.kinds[index]
    if (!one || launching) return
    launching = true
    dial.aim = { open: slot, index }
    let growing: ReturnType<typeof growInto> | null = null
    const here = element
    if (!stillness() && !(isDesktop && one.paintedApart) && here) {
      await hand.settled(slot, index)
      const shape = hand.shapeOf(slot, index)
      const card = cardOf(here)
      if (shape && card && here.isConnected)
        growing = growInto(card, here, {
          ...shape,
          slot,
          quarter: quarterOf(slot, slots.length),
          index,
          accent: getComputedStyle(here).getPropertyValue('--accent').trim() || 'currentColor',
          ground: getComputedStyle(here).backgroundColor,
        })
    }
    choosing()
    const making = one.make(paneId)
    const gone = growing ? await growing : await leftBehind()
    if (gone) return
    try {
      await making
    } finally {
      dial.aim = RESTING
      launching = false
    }
  }
  function overview() {
    if (!launching && !tabOverview.open) toggleTabOverview()
  }
  function pick(slot: number, index: number, how: Picked) {
    if (how === 'others' && others(slot, index)) return
    void launch(slot, index)
  }

  function taken(): boolean {
    if (!element) return false
    const at = document.activeElement
    if (element.contains(at)) return true
    if (at && at !== document.body) return false
    element.focus(UNASKED)
    return document.activeElement === element
  }
  function showingHere(): boolean {
    return chosenOn === undefined || workspace.showing(paneId)?.id === chosenOn
  }
  $effect(() => {
    if (workspace.panes.focusedId !== paneId || !showingHere()) return
    if (taken()) return
    const until = performance.now() + 1000
    let frame = requestAnimationFrame(function again() {
      if (!taken() && performance.now() < until) frame = requestAnimationFrame(again)
    })
    return () => cancelAnimationFrame(frame)
  })
  function hears(): boolean {
    if (launching || tabOverview.open || overlays.depth > 0) return false
    if (workspace.panes.focusedId !== paneId || !showingHere()) return false
    return letterIsOurs(document.activeElement, element?.closest('[data-pane]') ?? element ?? null)
  }
  function steers(): boolean {
    const at = document.activeElement
    return at === null || at === document.body || at === document.documentElement || !!element?.contains(at)
  }
  function aim(next: Aim): true {
    element?.focus({ preventScroll: true })
    dial.aim = next
    return true
  }
  function steer(event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey || event.altKey || !steers()) return false
    if (event.key === 'Escape') {
      const next = escaped(dial.aim)
      return next !== null && aim(next)
    }
    if (event.key === 'Enter') {
      const { open, index } = dial
      if (open === null) {
        if (!event.repeat) overview()
        return true
      }
      const count = counts[open] ?? 0
      if (index !== null) pick(open, index, event.shiftKey ? 'others' : 'click')
      else if (count === 1) pick(open, 0, event.shiftKey ? 'others' : 'click')
      return true
    }
    const next = walked(dial.aim, event.key, counts)
    return next !== null && aim(next)
  }
  $effect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !hears()) return
      if (steer(event)) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const one = kindOfLetter(kinds, event)
      if (!one) return
      const place = placeOf(one)
      if (!place) return
      event.preventDefault()
      event.stopPropagation()
      pick(place[0], place[1], event.shiftKey ? 'others' : 'click')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
</script>

<div
  class="here"
  bind:this={element}
  data-new-here={paneId}
  role="toolbar"
  tabindex="0"
  aria-label="New tab"
  aria-activedescendant={told}
>
  <div class="room" style:--around={`${(1 - INNER / REACH) * 50}%`}>
    <Sun
      {id}
      {slots}
      {dial}
      {hand}
      touch={viewport.touch}
      locked={launching}
      onpick={pick}
      onready={(one: NewKindRow) => one.ready?.()}
    />
  </div>
</div>

<style>
  .here {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-6);
    background: var(--empty-ground, var(--bg));
    overflow: hidden;
    outline: none;
    container-type: size;
  }
  .room {
    position: relative;
    width: min(42rem, 100cqw, 100cqh);
  }
  :global(:root:not([data-pointing])) .here:focus-visible:not([aria-activedescendant]) .room::after {
    content: '';
    position: absolute;
    inset: var(--around);
    border-radius: 50%;
    pointer-events: none;
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
  }
</style>
