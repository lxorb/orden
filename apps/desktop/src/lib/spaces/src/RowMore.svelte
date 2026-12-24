<script lang="ts">
  import type { Snippet } from 'svelte'
  import { longPress } from '../../ui-kit/src/api'

  const {
    on,
    space,
    title,
    choose,
    about,
    children,
    held,
  }: {
    on: boolean
    space?: string
    title?: string
    choose: () => void
    about?: ((event: MouseEvent) => void) | undefined
    children: Snippet
    held?: (button: HTMLButtonElement) => void
  } = $props()
</script>

<div class="line" role="none">
  <button
    class="orden-row goes"
    class:is-on={on}
    data-space-drop={space}
    data-lands={space && on ? '' : undefined}
    role="menuitem"
    {title}
    {@attach held}
    onclick={choose}
    oncontextmenu={(event) => about?.(event)}
    use:longPress={(event) => about?.(event)}
  >
    {@render children()}
  </button>
  {#if about}
    <button
      class="orden-glyph more"
      role="menuitem"
      aria-haspopup="menu"
      title="More"
      aria-label="More"
      onclick={about}
    >
      <svg viewBox="0 0 13 13"
        ><circle cx="3" cy="6.5" r="1" /><circle cx="6.5" cy="6.5" r="1" /><circle cx="10" cy="6.5" r="1" /></svg
      >
    </button>
  {/if}
</div>

<style>
  .line {
    display: flex;
    align-items: center;
  }
  .goes {
    flex: 1;
    min-width: 0;
  }
  .goes:global(.is-drop) {
    box-shadow: inset 0 0 0 1px var(--accent);
    background: var(--accent-soft);
  }
  .more {
    opacity: 0;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .line:hover > .more,
    .more:focus-visible {
      opacity: 1;
    }
  }
  @media (hover: none) {
    .more {
      opacity: 1;
    }
  }
  .more svg {
    fill: currentColor;
    stroke: none;
  }
  button:focus-visible {
    outline-offset: -1px;
  }
</style>
