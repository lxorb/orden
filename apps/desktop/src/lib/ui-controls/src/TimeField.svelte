<script lang="ts">
  import { viewport } from '../../ui-kit/src/api'
  import { clockAfter, clockWords, readClock } from './calendar'
  import ClockSheet from './ClockSheet.svelte'

  const {
    value,
    onchange,
    label,
    placeholder = '',
    disabled = false,
    autofocus = false,
    clearable = true,
  }: {
    value: string
    onchange: (clock: string) => void
    label: string
    placeholder?: string
    disabled?: boolean
    autofocus?: boolean
    clearable?: boolean
  } = $props()
  let open = $state(false)
  const shown = $derived(value ? clockWords(value) : '')
  let asked: string | null = null
  $effect(() => {
    if (value === asked) asked = null
  })
  function settle(field: HTMLInputElement) {
    const typed = field.value.trim()
    const clock = typed === '' ? '' : readClock(typed)
    field.value = shown
    if (clock === null) {
      field.setAttribute('aria-invalid', 'true')
      return
    }
    field.removeAttribute('aria-invalid')
    if (clock !== value) onchange(clock)
  }
  function onkeydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.key === 'Escape') event.currentTarget.value = shown
    if (event.key === 'Enter') {
      settle(event.currentTarget)
      return
    }
    const step = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const field = event.currentTarget
    const typed = field.value === shown ? null : readClock(field.value)
    asked = clockAfter(typed ?? asked ?? (value || '00:00'), step * (event.shiftKey ? 60 : 5))
    field.value = shown
    field.removeAttribute('aria-invalid')
    onchange(asked)
  }
  function focusOnMount(node: HTMLElement) {
    if (autofocus) node.focus()
  }
</script>

{#if viewport.touch}
  <button
    type="button"
    class="orden-field is-value clock"
    class:empty={!shown}
    aria-label="{label}{shown ? `, ${shown}` : ''}"
    aria-haspopup="dialog"
    {disabled}
    use:focusOnMount
    onclick={() => (open = true)}>{shown || placeholder || label}</button
  >
  <ClockSheet
    {open}
    {label}
    {value}
    {clearable}
    onpick={(clock: string) => {
      open = false
      if (clock !== value) onchange(clock)
    }}
    onclose={() => (open = false)}
  />
{:else}
  <input
    class="orden-field is-value clock"
    type="text"
    inputmode="text"
    autocomplete="off"
    spellcheck="false"
    aria-label={label}
    {placeholder}
    {disabled}
    value={shown}
    use:focusOnMount
    onchange={(event) => settle(event.currentTarget)}
    onblur={() => (asked = null)}
    {onkeydown}
  />
{/if}

<style>
  .clock {
    font-variant-numeric: tabular-nums;
  }
  button.clock {
    min-height: var(--touch-target);
    font-size: var(--text-row);
    text-align: start;
  }
  .empty {
    color: var(--muted);
  }
</style>
