<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    label: string
    path?: string
    title?: string
    menu?: boolean
    dots?: boolean
    disabled?: boolean
    onpress: (event: MouseEvent) => void
    children?: Snippet
  }
  const { label, path, title = label, menu, dots, disabled, onpress, children }: Props = $props()
</script>

<button
  class="orden-glyph tool"
  {title}
  aria-label={label}
  aria-haspopup={menu ? 'menu' : undefined}
  {disabled}
  onclick={onpress}
>
  {#if path}<svg class:dots viewBox="0 0 13 13"><path d={path} /></svg>{/if}
  {@render children?.()}
</button>

<style>
  .tool {
    width: var(--row-height-sm);
    height: var(--row-height-sm);
  }
  .tool svg {
    stroke-width: 1.3;
  }
  .tool .dots {
    stroke-width: 2.2;
  }
</style>
