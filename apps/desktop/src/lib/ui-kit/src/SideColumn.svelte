<script lang="ts">
  import type { PanelSide } from '@orden/contracts'
  import type { Snippet } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import { layer } from './backstack.svelte'
  import { viewport } from './viewport.svelte'

  interface Props {
    side?: PanelSide
    label: string
    open: boolean
    over: boolean
    peek?: boolean
    drawn?: boolean
    pixels?: number | null
    share?: number
    drew?: Attachment<HTMLElement>
    onclose: () => void
    children: Snippet
    [name: `data-${string}`]: string | boolean | undefined
  }
  const {
    side = 'left',
    label,
    open,
    over,
    peek = false,
    drawn = false,
    pixels = null,
    share = 1,
    drew,
    onclose,
    children,
    ...data
  }: Props = $props()
  let aside: HTMLElement | undefined
  const shut = $derived(!open || over)
  const out = $derived(peek || over)
  let floated = false
  const floating = $derived.by(() => (floated = out || (floated && shut && !drawn)))
  $effect(() => layer('names', over, onclose, () => [aside], undefined, true))
</script>

<div
  class="column"
  class:shut
  class:floating
  class:peek={out}
  class:drawn
  inert={shut && !out && !(drawn && viewport.drawer)}
  style:--panel-width={pixels !== null && !drawn ? `${pixels}px` : undefined}
  style:--panel-share={share}
  style:--panel-other={share < 1 ? 'var(--panel-narrowest)' : '0px'}
>
  <aside
    {...data}
    bind:this={aside}
    {@attach drew}
    data-covers={floating ? (side === 'left' ? 'edge' : '') : undefined}
    aria-label={label}
    class:right={side === 'right'}
  >
    {@render children()}
  </aside>
</div>

<style>
  .column {
    flex: none;
    display: flex;
    min-height: 0;
    --panel-room: calc(100vw - var(--panes-floor));
    --panel-cap: clamp(
      var(--panel-narrowest),
      var(--panel-room) * var(--panel-share),
      var(--panel-room) - var(--panel-other)
    );
    width: min(var(--panel-width, var(--sidebar-width)), var(--panel-cap));
  }
  .column.floating {
    --panel-cap: 85vw;
  }
  .column.shut {
    width: 0;
    overflow: clip;
    visibility: hidden;
  }
  .column.shut:not(.peek, .drawn) aside {
    visibility: hidden;
    transform: translateX(calc(var(--away) * (100% + var(--card-inset) + var(--space-6))));
  }
  .column.shut.floating {
    position: relative;
    visibility: visible;
    overflow: visible;
  }
  .column.shut.floating aside {
    position: absolute;
    inset-block: var(--card-inset);
    inset-inline-start: var(--card-inset);
    z-index: var(--z-drawer);
    border: 0;
    border-radius: var(--card-radius);
    background:
      linear-gradient(var(--side-ground), var(--side-ground)),
      linear-gradient(var(--chrome-ground), var(--chrome-ground)), var(--bg);
    box-shadow:
      var(--card-shadow),
      0 0 0 1px var(--card-edge),
      var(--shadow-lg);
    transition: var(--dur-fast) var(--ease-out) -16ms;
    transition-property: transform, visibility;
  }
  .column.shut.floating aside.right {
    inset-inline: auto var(--card-inset);
  }
  aside {
    --away: -1;
    position: relative;
    width: min(var(--panel-width, var(--sidebar-width)), var(--panel-cap));
    flex: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-inline-end: 1px solid var(--chrome-seam);
    background: var(--side-ground, var(--side-bar-bg-color));
  }
  aside.right {
    --away: 1;
    border-inline-end: 0;
    border-inline-start: 1px solid var(--chrome-seam);
  }
  .column.drawn {
    display: contents;
  }
  .column.drawn aside {
    width: 20rem;
  }
  :global(:root:not([data-drawer])) .column.drawn.shut aside {
    display: none;
  }
  :global([data-drawer]) .column.drawn aside {
    width: min(78vw, 20rem);
  }
  :global([data-drawer][data-narrow]) .column.drawn aside {
    flex: 1;
    width: auto;
    min-width: 0;
    border-inline: 0;
    background: var(--bg);
  }
</style>
