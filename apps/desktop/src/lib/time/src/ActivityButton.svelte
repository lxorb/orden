<script lang="ts">
  import ActivityLayer from './ActivityLayer.svelte'
  import ActivityMark from './ActivityMark.svelte'
  import { nameOf } from './look'

  const {
    value,
    placeholder,
    onpick,
    onmanage,
  }: {
    value: string | null
    placeholder: string
    onpick: (activity: string) => void
    onmanage: () => void
  } = $props()
  let open = $state(false)
  let button = $state<HTMLElement | null>(null)
</script>

<button
  type="button"
  class={value === null ? 'orden-button' : 'orden-press chosen'}
  aria-haspopup="listbox"
  aria-expanded={open}
  data-time-pick
  bind:this={button}
  onclick={() => (open = !open)}
>
  {#if value !== null}<ActivityMark activity={value} size={18} />{/if}
  <span class="orden-one-line" dir="auto">{nameOf(value, placeholder)}</span>
  <svg class="orden-stroked chevron" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" /></svg>
</button>
{#if open && button}
  <ActivityLayer from={button} chosen={value} {onpick} {onmanage} onclose={() => (open = false)} />
{/if}

<style>
  .chosen {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    max-width: 100%;
    min-height: var(--row-height);
    padding: 0 var(--space-2);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
    cursor: default;
  }
  .chevron {
    flex: none;
    width: var(--icon-sm);
    height: var(--icon-sm);
    stroke-width: 1.4;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .chosen .chevron {
    stroke: var(--muted);
  }
  [aria-expanded='true'] .chevron {
    transform: rotate(180deg);
  }
</style>
