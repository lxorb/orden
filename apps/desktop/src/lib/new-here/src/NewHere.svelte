<script lang="ts">
  import { onDestroy } from 'svelte'
  import Sun from './Sun.svelte'
  import { growth } from './grow'
  import { kindOfLetter, type NewKindRow, offeredKinds, slotsOf } from './new-kinds'
  import { walked } from './sun-keys'
  import { type Aim, INNER, type Point, quarterOf, REACH, RESTING } from './sun-shape'
  import { menu, overlays, viewport } from '../../ui-kit/src/api'
  import { isDesktop, stillness } from '../../platform/src/api'
  import { takesWords } from '../../ui-controls/src/api'
  import { tabOverview, toggleTabOverview, workspace } from '../../workspace/src/api'

  const { paneId, chosenOn }: { paneId: string; chosenOn?: string } = $props()
  const LEFT_BEHIND = 600
  const UNASKED = { preventScroll: true, focusVisible: false }
  const slots = $derived(slotsOf(offeredKinds()))
  const id = $props.id()
  let pointed = $state.raw<Aim>(RESTING)
  let launched = $state.raw<Aim | null>(null)
  const aim = $derived(launched ?? pointed)
  let element = $state<HTMLElement>()
  let sun = $state<{ outlineOf(one: NewKindRow, slot: number, index: number): Promise<Point[] | null> }>()
  const told = $derived(
    aim.open === null ? undefined : aim.index === null ? `${id}-${aim.open}` : `${id}-${aim.open}-${aim.index}`,
  )
  const gone = new Promise<true>((done) => onDestroy(() => done(true)))

  function aimAt(next: Aim) {
    if (next.open === pointed.open && next.index === pointed.index) return
    pointed = next
    if (next.open !== null && next.index !== null) void slots[next.open]?.[next.index]?.ready?.()
  }
  function start(make: () => unknown) {
    if (chosenOn !== undefined) workspace.chosenOn(chosenOn)
    workspace.focusPane(paneId)
    return make()
  }
  async function launch(one: NewKindRow, slot: number, index: number) {
    if (launched) return
    launched = { open: slot, index }
    void one.ready?.()
    const here = element
    const card = here?.closest('[data-pane]')?.querySelector<HTMLElement>(':scope > .card')
    const still = !card || stillness() || (isDesktop && one.paintedApart)
    const drawn = still ? null : await sun?.outlineOf(one, slot, index)
    let grow = here && card && drawn ? growth(card, here, drawn, quarterOf(slot, slots.length)) : null
    void gone.then(() => grow?.())
    const making = start(() => one.make(paneId))
    if (await Promise.race([gone, new Promise<false>((done) => setTimeout(done, LEFT_BEHIND, false))])) return
    try {
      await making
    } finally {
      grow = null
      pointed = RESTING
      launched = null
    }
  }
  async function showOthers(one: NewKindRow, card: Element) {
    const box = card.getBoundingClientRect()
    const at = new MouseEvent('contextmenu', { clientX: box.left, clientY: box.bottom })
    const rows = await one.others?.((make) => void start(make))
    menu.show(at, rows ?? [], { title: one.label, opener: card })
  }
  function pick(slot: number, index: number, others: boolean) {
    const one = slots[slot]?.[index]
    if (!one) return
    const group = element?.querySelector(`[data-slot="${slot}"]`)
    const card = group?.querySelector(`[data-index="${index}"]`) ?? group
    if (others && one.others && card) void showOthers(one, card)
    else void launch(one, slot, index)
  }

  const idle = (at: Element | null) => at === null || at === document.body || at === document.documentElement
  const showingHere = () => chosenOn === undefined || workspace.showing(paneId)?.id === chosenOn
  function taken(): boolean {
    if (!element) return false
    if (idle(document.activeElement)) element.focus(UNASKED)
    return element.contains(document.activeElement)
  }
  $effect(() => {
    if (workspace.panes.focusedId !== paneId || !showingHere() || taken()) return
    const until = performance.now() + 1000
    let frame = requestAnimationFrame(function again() {
      if (!taken() && performance.now() < until) frame = requestAnimationFrame(again)
    })
    return () => cancelAnimationFrame(frame)
  })
  function hears(): boolean {
    if (launched || tabOverview.open || overlays.depth > 0) return false
    if (workspace.panes.focusedId !== paneId || !showingHere()) return false
    const at = document.activeElement
    return idle(at) || (!takesWords(at) && !!element?.closest('[data-pane]')?.contains(at))
  }
  function steered(event: KeyboardEvent): boolean {
    const at = document.activeElement
    if (event.ctrlKey || event.metaKey || event.altKey || !(idle(at) || element?.contains(at))) return false
    if (event.key === 'Enter') {
      const index = aim.index ?? (slots[aim.open ?? -1]?.length === 1 ? 0 : null)
      if (aim.open !== null && index !== null) pick(aim.open, index, event.shiftKey)
      else if (aim.open === null && !event.repeat) toggleTabOverview()
      return true
    }
    const counts = slots.map((one) => one.length)
    const next = event.key === 'Escape' && aim.open !== null ? RESTING : walked(aim, event.key, counts)
    if (!next) return false
    element?.focus({ preventScroll: true })
    aimAt(next)
    return true
  }
  function lettered(event: KeyboardEvent): boolean {
    const one = kindOfLetter(slots.flat(), event)
    const slot = slots.findIndex((kinds) => one && kinds.includes(one))
    if (one) pick(slot, slots[slot]?.indexOf(one) ?? 0, event.shiftKey)
    return one !== null
  }
  function onKey(event: KeyboardEvent) {
    if (event.defaultPrevented || !hears() || !(steered(event) || lettered(event))) return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<svelte:window onkeydowncapture={onKey} />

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
      bind:this={sun}
      {id}
      {slots}
      {aim}
      touch={viewport.touch}
      locked={launched !== null}
      onaim={aimAt}
      onpick={pick}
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
