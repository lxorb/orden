<script lang="ts">
  import { chorded, focusWhen, opensAt, viewport, type Walk, walk } from '../../ui-kit/src/api'
  import type { IconNode } from 'lucide'
  import Glyph from './Glyph.svelte'
  import Popup from './Popup.svelte'

  interface Option {
    value: string
    label: string
    danger?: boolean
    note?: string
    divided?: boolean
    icon?: IconNode
    tint?: string
  }
  const {
    value,
    options,
    onchange,
    label,
    plain = false,
    disabled = false,
    autofocus = false,
    placeholder = '',
  }: {
    value: string
    options: Option[]
    onchange: (value: string) => void
    label?: string
    plain?: boolean
    disabled?: boolean
    autofocus?: boolean
    placeholder?: string
  } = $props()
  let open = $state(false)
  let walking = $state<Walk>({ cursor: null, typed: '', typedAt: 0 })
  let hovered = $state<number | null>(null)
  let above = $state(false)
  let host = $state<HTMLElement>()
  let list = $state<HTMLElement>()
  const current = $derived(options.find((one) => one.value === value))
  const id = `select-${Math.random().toString(36).slice(2, 8)}`
  const moved = $derived(walking.cursor !== null && options[walking.cursor]?.value !== value)
  const lit = $derived(viewport.touch ? (moved ? walking.cursor : null) : (hovered ?? walking.cursor))
  const ROW = 32
  const MOST = 280
  function show() {
    walking = opensAt(options.findIndex((one) => one.value === value))
    hovered = null
    if (host && !viewport.touch) {
      const box = host.getBoundingClientRect()
      const scroller = host.closest('[data-scrolls]') ?? document.documentElement
      const limit = scroller.getBoundingClientRect().bottom
      const needed = Math.min(MOST, options.length * ROW + 8) + 6
      above = box.bottom + needed > limit && box.top - needed > 0
    }
    open = true
  }
  const close = () => (open = false)
  function choose(next: string) {
    close()
    if (next !== value) onchange(next)
  }
  function onKey(event: KeyboardEvent) {
    if (chorded(event)) return
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault()
        show()
      }
      return
    }
    const step = walk(
      event.key,
      event.timeStamp,
      options.map((one) => one.label),
      walking,
    )
    if (step.took) event.preventDefault()
    walking = step.walk
    const chosen = options[step.chose ?? -1]
    if (chosen) choose(chosen.value)
    if (step.shut) close()
    else {
      hovered = null
      if (walking.cursor !== null) list?.children[walking.cursor]?.scrollIntoView({ block: 'nearest' })
    }
  }
</script>

{#snippet mark(option: Option | undefined)}
  {#if option?.icon}<span class="glyph" style:color={option.tint}><Glyph node={option.icon} /></span>{/if}
{/snippet}

<div class="select orden-setting-value" class:plain class:open bind:this={host}>
  <button
    type="button"
    class="orden-press trigger orden-field is-value"
    {disabled}
    role="combobox"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label={label}
    aria-controls={open ? id : undefined}
    aria-activedescendant={open && walking.cursor !== null ? `${id}-${walking.cursor}` : undefined}
    use:focusWhen={autofocus}
    onclick={() => (open ? close() : show())}
    onkeydown={onKey}
  >
    {@render mark(current)}
    <span class="text orden-one-line">{current?.label ?? placeholder}</span>
    <svg class="chevron orden-stroked" viewBox="0 0 10 10"><path d="M2 4l3 3 3-3" /></svg>
  </button>

  <Popup source="names" {open} title={label} from={host} {above} rows onclose={close}>
    <ul
      {id}
      class="list"
      role="listbox"
      aria-label={label}
      bind:this={list}
      onmouseleave={() => (hovered = null)}
      onmousedown={(event) => event.preventDefault()}
    >
      {#each options as option, index (option.value)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          class="orden-press is-bare"
          id="{id}-{index}"
          role="option"
          aria-selected={option.value === value}
          class:cursor={index === lit}
          class:chosen={option.value === value}
          class:danger={option.danger}
          class:divided={option.divided}
          onmousemove={() => (hovered = index)}
          onclick={() => choose(option.value)}
        >
          {@render mark(option)}
          <span class="text"
            >{option.label}{#if option.note}<span class="mark" title={option.note} aria-hidden="true">*</span
              >{/if}</span
          >
          {#if option.note}<span class="orden-said">{option.note}</span>{/if}
          {#if option.value === value}
            <svg class="tick orden-stroked" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 5" /></svg>
          {/if}
        </li>
      {/each}
    </ul>
  </Popup>
</div>

<style>
  .select {
    position: relative;
    display: block;
    width: 100%;
  }
  .select:is(.plain, :global(:is(.orden-setting, .orden-setting > .orden-acts) > *)) {
    width: auto;
    min-width: 0;
    margin-inline-end: calc(-1 * var(--space-and-half));
  }
  .trigger {
    width: 100%;
    gap: var(--space-2);
  }
  .open .trigger {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }
  .text {
    unicode-bidi: isolate;
  }
  .trigger .text {
    flex: 1;
    min-width: 0;
  }
  .mark {
    margin-inline-start: 1px;
    color: var(--muted);
    font-size: 0.78em;
    line-height: 1;
    vertical-align: super;
  }
  .glyph {
    --mark: var(--icon-sm);
    flex: none;
    display: inline-flex;
  }
  .chevron {
    flex: none;
    width: var(--icon-sm);
    height: var(--icon-sm);
    stroke: var(--muted);
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .open .chevron {
    transform: rotate(180deg);
  }
  .select:is(.plain, :global(:is(.orden-setting, .orden-setting > .orden-acts) > *)) .trigger {
    justify-content: flex-end;
    padding: var(--space-and-half);
    border: none;
    background: none;
    color: var(--muted-strong);
  }
  .select:is(.plain, :global(:is(.orden-setting, .orden-setting > .orden-acts) > *)) .trigger .text {
    flex: 0 1 auto;
  }
  .select:is(.plain, :global(:is(.orden-setting, .orden-setting > .orden-acts) > *)).open .trigger {
    box-shadow: none;
    color: var(--text-strong);
  }
  .select:is(.plain, :global(:is(.orden-setting, .orden-setting > .orden-acts) > *)) .trigger:focus-visible {
    color: var(--text-strong);
  }
  .list {
    margin: 0;
    padding: var(--space-1);
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 30px;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    white-space: nowrap;
    cursor: default;
    content-visibility: auto;
    contain-intrinsic-size: auto 30px;
  }
  li.divided {
    position: relative;
    content-visibility: visible;
    margin-top: calc(var(--space-1) * 2 + 1px);
  }
  li.divided::before {
    content: '';
    position: absolute;
    inset-inline: var(--space-1);
    top: calc(-1 * var(--space-1) - 1px);
    border-top: 1px solid var(--line);
  }
  li .text {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  li.cursor {
    background: var(--accent-soft);
  }
  li.cursor,
  li.chosen {
    color: var(--text-strong);
  }
  li.danger {
    color: var(--danger-word);
  }
  li.danger.cursor {
    background: var(--danger-soft);
  }
  .tick {
    flex: none;
    width: 14px;
    height: 14px;
    stroke: var(--accent);
  }
  :global([data-touch]) .list {
    flex: 1;
    min-height: 0;
    padding-inline: var(--space-2);
    padding-bottom: var(--space-2);
    overflow-y: auto;
  }
  :global([data-touch]) li {
    gap: var(--touch-gap);
    min-height: var(--touch-row);
    padding: 0 var(--touch-pad);
    border-radius: var(--radius-md);
    font-size: var(--touch-text);
    white-space: normal;
  }
  :global([data-touch]) li .text {
    min-width: 0;
    overflow: visible;
  }
  :global([data-touch]) .tick {
    width: 18px;
    height: 18px;
  }
  :global([data-touch]) .trigger {
    min-height: var(--touch-target);
    font-size: var(--touch-text);
  }
</style>
