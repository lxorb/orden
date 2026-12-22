<script lang="ts">
  import { SEARCH_MARK } from './panel-marks'
  import { keepFocus } from './roving'

  const {
    field = false,
    tip,
    onclick,
  }: { field?: boolean; tip: (node: HTMLElement) => () => void; onclick: (() => void) | undefined } = $props()
</script>

<button
  class={field ? 'orden-field wide' : 'orden-glyph search'}
  data-overview-keeps
  {@attach tip}
  aria-label="Search notes and commands"
  onpointerdown={keepFocus}
  onmousedown={keepFocus}
  {onclick}
>
  <svg class:orden-field-mark={field} viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>
  {#if field}Search{/if}
</button>

<style>
  .search {
    align-self: center;
  }
  .wide {
    padding: 0 calc(var(--row-pad) - 1px);
    color: var(--muted);
  }
</style>
