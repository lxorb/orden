<script lang="ts">
  import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs'
  import type { Snippet } from 'svelte'
  import { longPress } from '../../ui-kit/src/api'
  import Glyph from './Glyph.svelte'

  const {
    label,
    detail,
    title,
    mark,
    tint,
    disabled = false,
    onopen,
    onmenu,
    children,
  }: {
    label: string
    detail?: string | undefined
    title: string
    mark: Snippet
    tint?: string | undefined
    disabled?: boolean
    onopen: () => void
    onmenu?: (event: MouseEvent) => void
    children?: Snippet
  } = $props()
  function held(node: HTMLElement) {
    if (!onmenu) return
    const press = longPress(node, onmenu)
    return () => press.destroy()
  }
</script>

<div class="orden-setting row" class:pressable={!disabled} role="group" aria-label={label}>
  <button class="orden-text open" {disabled} {title} onclick={onopen} oncontextmenu={onmenu} {@attach held}>
    <span class="orden-setting-mark" style:color={tint} aria-hidden="true">{@render mark()}</span>
    <span class="orden-one-line">{label}</span>
    {#if detail}<small class="orden-row-meta orden-one-line detail">{detail}</small>{/if}
  </button>
  {@render children?.()}
  {#if onmenu}
    <button class="orden-glyph more" title="More" aria-label="More" aria-haspopup="menu" onclick={onmenu}>
      <Glyph node={Ellipsis} />
    </button>
  {/if}
</div>

<style>
  .row {
    position: relative;
    flex-wrap: nowrap;
  }
  .open {
    flex: 1;
    align-self: stretch;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .open::after {
    content: '';
    position: absolute;
    inset: 0;
  }
  .detail {
    flex: 1 1 var(--space-7);
    max-width: max-content;
  }
  .more {
    position: relative;
  }
</style>
