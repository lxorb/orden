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
  class="choose"
  class:start={value === null}
  aria-haspopup="listbox"
  aria-expanded={open}
  data-time-pick
  bind:this={button}
  onclick={() => (open = !open)}
>
  {#if value !== null}<ActivityMark activity={value} size={18} />{/if}
  <span class="name" class:none={value === null} dir="auto">{nameOf(value, placeholder)}</span>
  <svg class="chevron" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" /></svg>
</button>
{#if open && button}
  <ActivityLayer from={button} chosen={value} {onpick} {onmanage} onclose={() => (open = false)} />
{/if}

<style>
  .choose {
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
    font-size: var(--text-base, 1rem);
    font-weight: var(--weight-strong);
    cursor: default;
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .choose:hover {
      border-color: var(--accent);
    }
  }
  .start {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
  }
  .start .none {
    color: inherit;
  }
  .start .chevron {
    stroke: currentColor;
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .none {
    color: var(--muted-strong);
  }
  .chevron {
    flex: none;
    width: var(--icon-sm);
    height: var(--icon-sm);
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  [aria-expanded='true'] .chevron {
    transform: rotate(180deg);
  }
</style>
