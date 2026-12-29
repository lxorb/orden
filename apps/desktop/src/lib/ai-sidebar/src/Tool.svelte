<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    label: string
    path?: string
    title?: string
    menu?: boolean
    round?: boolean
    small?: boolean
    on?: boolean | undefined
    disabled?: boolean
    onpress: (event: MouseEvent) => void
    children?: Snippet
  }
  const { label, path, title = label, menu, round, small, on, disabled, onpress, children }: Props = $props()
</script>

<button
  class="orden-glyph tool"
  class:is-on={on}
  class:round
  class:small
  {title}
  aria-label={label}
  aria-pressed={on}
  aria-haspopup={menu ? 'menu' : undefined}
  {disabled}
  onclick={onpress}
>
  {#if path}<svg viewBox="0 0 13 13" aria-hidden="true"><path d={path} /></svg>{/if}
  {@render children?.()}
</button>

<style>
  .tool {
    width: var(--row-height-sm);
    height: var(--row-height-sm);
  }
  .tool.is-on {
    color: var(--accent-word);
  }
  .round {
    border-radius: 50%;
  }
  .small svg {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
</style>
