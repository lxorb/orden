<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { closeOnBack, hang, overlays, viewport } from '../../ui-kit/src/api'
  import { dur, fade, fly } from '../../platform/src/api'
  import Calendar from './Calendar.svelte'
  import { dayWords, momentShown, readDate, readMoment, todayIso } from './calendar'
  import TimeField from './TimeField.svelte'

  const {
    value,
    time,
    onchange,
    label,
    placeholder = 'No date',
    clearable = true,
    disabled = false,
    autofocus = false,
    bare = false,
    chip = false,
    fromToday = false,
  }: {
    value: string
    time?: string
    onchange: (iso: string, time: string) => void
    label: string
    placeholder?: string
    clearable?: boolean
    disabled?: boolean
    autofocus?: boolean
    bare?: boolean
    chip?: boolean
    fromToday?: boolean
  } = $props()
  let open = $state(false)
  let host = $state<HTMLElement>()
  let field = $state<HTMLInputElement>()
  let opener = $state<HTMLButtonElement>()
  let pop = $state<HTMLElement>()
  let wrong = $state<'unread' | 'passed' | null>(null)
  const timed = $derived(time !== undefined)
  let draft = $state.raw<{ iso: string; clock: string } | null>(null)
  const moment = $derived(draft ?? { iso: value, clock: time ?? '' })
  const shown = $derived(momentShown(moment.iso, moment.clock))
  const popId = `date-${Math.random().toString(36).slice(2, 8)}`
  function close(refocus = false) {
    open = false
    draft = null
    if (refocus) (field ?? opener)?.focus()
  }
  function keep(iso: string, clock: string) {
    wrong = null
    const next = { iso, clock: iso ? clock : '' }
    if (next.iso === moment.iso && next.clock === moment.clock) return
    if (open) draft = next
    onchange(next.iso, next.clock)
  }
  function pick(iso: string) {
    keep(iso, moment.clock)
    if (!timed || !iso) close(true)
  }
  function read(words: string): { iso: string; clock: string } | null {
    if (words === '') return clearable ? { iso: '', clock: '' } : moment
    if (timed) return readMoment(words)
    const iso = readDate(words)
    return iso === null ? null : { iso, clock: '' }
  }
  function settle(typed: HTMLInputElement) {
    if (typed.value === shown) return
    const said = read(typed.value.trim())
    typed.value = shown
    if (said === null) wrong = 'unread'
    else if (fromToday && said.iso && said.iso !== moment.iso && said.iso < todayIso()) wrong = 'passed'
    else keep(said.iso, said.clock)
  }
  function onFieldKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.isComposing) return
    if (event.key === 'Enter') {
      settle(event.currentTarget)
    } else if (event.key === 'ArrowDown' && !open) {
      event.preventDefault()
      open = true
    }
  }
  function onPopKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.isComposing) {
      event.preventDefault()
      if (!event.target.hasAttribute('aria-invalid')) close(true)
      return
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close(true)
  }
  const opens = $derived({
    type: 'button',
    'aria-haspopup': 'dialog',
    'aria-expanded': open,
    'aria-controls': open ? popId : undefined,
    disabled,
    onclick: () => (open ? close() : (open = true)),
  } as const)
  function focusOnMount(node: HTMLElement) {
    if (autofocus) node.focus()
  }
  $effect(() =>
    open
      ? overlays.show(
          () => close(),
          () => [host, pop],
          opener ?? null,
        )
      : undefined,
  )
  $effect(() => closeOnBack(open && viewport.touch, () => close()))
</script>

{#snippet picker()}
  <Calendar value={moment.iso} {label} {fromToday} autofocus onpick={pick} />
  {#if timed}
    <div class="time">
      <TimeField
        label="Time"
        placeholder="No time"
        value={moment.clock}
        onchange={(next: string) => keep(moment.iso || (next && todayIso()), next)}
      />
    </div>
  {/if}
  <div class="foot">
    <button type="button" class="orden-chip" onclick={() => pick(todayIso())}>Today</button>
    {#if clearable && moment.iso}
      <button type="button" class="orden-chip" onclick={() => pick('')}>Clear</button>
    {/if}
    {#if timed}
      <button type="button" class="orden-chip" onclick={() => close(true)}>Done</button>
    {/if}
  </div>
{/snippet}

<div class="date" class:is-chip={chip} bind:this={host}>
  {#if chip}
    <button bind:this={opener} class="orden-chip" class:is-on={value} {...opens}>
      {label}
      {#if value}<span class="day">{dayWords(value)}</span>{/if}
    </button>
  {:else}
    <div class={bare ? 'bare' : 'box orden-field is-value'} class:open>
      <span class="fit">
        <span class="room" aria-hidden="true">{shown || placeholder || ' '}</span>
        <input
          bind:this={field}
          type="text"
          autocomplete="off"
          spellcheck="false"
          aria-label={label}
          {placeholder}
          {disabled}
          value={shown}
          aria-invalid={wrong ? 'true' : undefined}
          use:focusOnMount
          oninput={() => (wrong = null)}
          onchange={(event) => settle(event.currentTarget)}
          onkeydown={onFieldKey}
        />
      </span>
      <button bind:this={opener} class="orden-glyph" aria-label="Choose a date" {...opens}>
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></svg
        >
      </button>
    </div>
  {/if}
  {#if wrong === 'passed'}<p class="passed" role="alert">Choose today or later</p>{/if}

  {#if open && viewport.touch}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="orden-scrim scrim" transition:fade={{ duration: dur(130) }} onclick={() => close()}></div>
    <div
      id={popId}
      class="sheet"
      data-covers
      role="dialog"
      aria-label={label}
      tabindex="-1"
      bind:this={pop}
      onkeydown={onPopKey}
      transition:fly={{ y: 32, duration: dur(220), easing: cubicOut }}
    >
      <p class="heading">{label}</p>
      {@render picker()}
    </div>
  {:else if open}
    <div
      id={popId}
      class="orden-layer pop"
      role="dialog"
      aria-label={label}
      tabindex="-1"
      bind:this={pop}
      use:hang={{ side: 'below', gap: 4, from: host ?? null }}
      onkeydown={onPopKey}
      transition:fly={{ y: -4, duration: dur(120), easing: cubicOut }}
    >
      {@render picker()}
    </div>
  {/if}
</div>

<style>
  .date {
    position: relative;
    display: block;
    width: 100%;
  }
  .is-chip {
    width: auto;
  }
  .day {
    font-weight: var(--weight-strong);
  }
  .fit {
    position: relative;
    flex: 1;
    align-self: stretch;
    display: flex;
    align-items: center;
    font-variant-numeric: tabular-nums;
  }
  .room {
    padding-inline-end: var(--space-1);
    visibility: hidden;
    white-space: pre;
  }
  .fit > input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .box .fit > input {
    inset-block: calc(-1px - var(--space-2));
    height: auto;
  }
  .open:not(.bare) {
    border-color: var(--accent);
  }
  .bare {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .bare input {
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
  }
  .bare .orden-glyph {
    width: 22px;
    height: 22px;
  }
  .orden-glyph > svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .passed {
    margin: var(--space-1) 0 0;
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .pop {
    z-index: var(--z-menu);
  }
  :global([data-touch]) .box {
    min-height: var(--touch-target);
    font-size: var(--touch-text);
  }
  .time {
    display: flex;
    align-self: stretch;
    padding: 0 var(--space-2) var(--space-2);
  }
  .foot {
    display: flex;
    gap: var(--space-2);
    padding: 0 var(--space-2) var(--space-2);
  }
  .scrim {
    --scrim-z: var(--z-menu);
    --scrim-ink: 55%;
    --scrim-blur: 2px;
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: var(--keyboard, 0px);
    z-index: var(--z-menu);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-bottom: var(--touch-bottom);
    background: var(--surface);
    border-top: 1px solid var(--line-strong);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    box-shadow: var(--shadow-lg);
  }
  .heading {
    align-self: stretch;
    margin: 0;
    padding: 14px 20px 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--muted);
  }
</style>
