<script lang="ts">
  import ActivityMark from './ActivityMark.svelte'
  import { nameOf, tintOf } from './look'

  const { activity, onclick }: { activity: string | null; onclick: (event: MouseEvent) => void } = $props()
</script>

<button
  type="button"
  class="orden-chip is-shrinkable chip"
  class:is-filled={activity !== null}
  class:none={activity === null}
  style:--tint={tintOf(activity)}
  aria-haspopup="listbox"
  data-time-chip
  {onclick}
>
  {#if activity !== null}<ActivityMark {activity} size={14} />{/if}
  <span class="name orden-one-line" dir="auto">{nameOf(activity, 'Choose activity')}</span>
</button>

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-and-half);
    max-width: 100%;
  }
  .chip.is-filled {
    background: color-mix(in srgb, var(--tint) 18%, transparent);
    color: color-mix(in srgb, var(--tint) 30%, var(--text-strong));
    font-weight: var(--weight-strong);
  }
  .none {
    border-style: dashed;
  }
</style>
