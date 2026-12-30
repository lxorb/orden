<script lang="ts">
  import { dayOf } from '../../platform/src/api'
  import { focusWhen } from '../../ui-kit/src/api'
  import Calendar from './Calendar.svelte'
  import { dayWords, momentShown, readDate, readMoment } from './calendar'
  import Popup from './Popup.svelte'
  import TimeField from './TimeField.svelte'

  const {
    value,
    time,
    onchange,
    label,
    placeholder = 'No date',
    clearable = true,
    autofocus = false,
    form = 'box',
    fromToday = false,
  }: {
    value: string
    time?: string
    onchange: (iso: string, time: string) => void
    label: string
    placeholder?: string
    clearable?: boolean
    autofocus?: boolean
    form?: 'box' | 'bare' | 'chip'
    fromToday?: boolean
  } = $props()
  let open = $state(false)
  let host = $state<HTMLElement>()
  let field = $state<HTMLInputElement>()
  let opener = $state<HTMLButtonElement>()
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
    else if (fromToday && said.iso && said.iso !== moment.iso && said.iso < dayOf()) wrong = 'passed'
    else keep(said.iso, said.clock)
  }
  function onFieldKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.key === 'Escape') event.currentTarget.value = shown
    else if (event.key === 'Enter') settle(event.currentTarget)
    else if (event.key === 'ArrowDown' && !open) {
      event.preventDefault()
      open = true
    }
  }
  function onPopKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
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
    onclick: () => (open ? close() : (open = true)),
  } as const)
</script>

<div class="date" class:is-chip={form === 'chip'} bind:this={host}>
  {#if form === 'chip'}
    <button bind:this={opener} class="orden-chip" class:is-on={value} {...opens}>
      {label}
      {#if value}<span class="day">{dayWords(value)}</span>{/if}
    </button>
  {:else}
    <div class={form === 'bare' ? 'bare' : 'box orden-field is-value'} class:open>
      <span class="fit">
        <span class="room" aria-hidden="true">{shown || placeholder || ' '}</span>
        <input
          bind:this={field}
          type="text"
          autocomplete="off"
          spellcheck="false"
          aria-label={label}
          {placeholder}
          value={shown}
          aria-invalid={wrong ? 'true' : undefined}
          use:focusWhen={autofocus}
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
  {#if wrong === 'passed'}<p class="passed orden-wrong" role="alert">Choose today or later</p>{/if}

  <Popup
    source="app"
    {open}
    title={label}
    from={host}
    opener={opener ?? null}
    onclose={() => close()}
    id={popId}
    role="dialog"
    aria-label={label}
    tabindex={-1}
    onkeydown={onPopKey}
  >
    <div class="picker">
      <Calendar value={moment.iso} {label} {fromToday} autofocus onpick={pick} />
      {#if timed}
        <div class="time">
          <TimeField
            label="Time"
            placeholder="No time"
            value={moment.clock}
            onchange={(next: string) => keep(moment.iso || (next && dayOf()), next)}
          />
        </div>
      {/if}
      <div class="foot">
        <button type="button" class="orden-chip" onclick={() => pick(dayOf())}>Today</button>
        {#if clearable && moment.iso}
          <button type="button" class="orden-chip" onclick={() => pick('')}>Clear</button>
        {/if}
        {#if timed}
          <button type="button" class="orden-chip" onclick={() => close(true)}>Done</button>
        {/if}
      </div>
    </div>
  </Popup>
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
  .is-chip > button {
    width: 100%;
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
  .passed {
    margin-top: var(--space-1);
  }
  :global([data-touch]) .box {
    min-height: var(--touch-target);
    font-size: var(--touch-text);
  }
  .time,
  .foot {
    display: flex;
    gap: var(--space-2);
    padding: 0 var(--space-2) var(--space-2);
  }
  .time {
    align-self: stretch;
  }
  :global([data-touch]) .picker {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
</style>
