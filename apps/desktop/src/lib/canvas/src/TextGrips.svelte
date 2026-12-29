<script lang="ts">
  import { drags, type Grip } from '../../ui-kit/src/api'
  import { hugged, LEAST_TEXT, type TextNode, withWidth } from '../../plane/src/api'
  import type { CanvasStore } from './store.svelte'

  const { store, node, unit, turn = 0 }: { store: CanvasStore; node: TextNode; unit: number; turn?: number } = $props()
  const GRIPS = [
    { side: 'left', grows: -1 },
    { side: 'right', grows: 1 },
  ] as const
  const pulls = (grows: 1 | -1): Grip => ({
    alone: true,
    lift(down) {
      const was = node
      const run = `wide:${String(down.timeStamp)}`
      const end = was.x + was.width
      return {
        move({ clientX, clientY }) {
          const across = (clientX - down.clientX) * Math.cos(turn) + (clientY - down.clientY) * Math.sin(turn)
          const width = Math.max(LEAST_TEXT, Math.round(was.width + grows * across * unit))
          store.edit((canvas) => withWidth(canvas, was.id, { x: grows < 0 ? end - width : was.x, width }), run)
        },
        drop: () => undefined,
        undone: () => store.plane.takeBack(run),
      }
    },
  })
  function still(event: Event) {
    event.stopPropagation()
    event.preventDefault()
  }
</script>

{#each GRIPS as { side, grows } (side)}
  <div
    class="grip"
    role="presentation"
    data-side={side}
    use:drags={pulls(grows)}
    onpointerdown={still}
    onmousedown={still}
    ondblclick={(event) => {
      still(event)
      store.edit((canvas) => hugged(canvas, node.id))
    }}
    style:--unit={unit}
  ></div>
{/each}

<style>
  .grip {
    --wide: 24px;
    --beyond: min(-4px * var(--unit), 25% - var(--wide) / 2 * var(--unit));
    position: absolute;
    top: 50%;
    width: var(--wide);
    height: 28px;
    translate: -50% -50%;
    scale: var(--unit);
    display: grid;
    place-items: center;
    cursor: ew-resize;
    touch-action: none;
  }
  .grip[data-side='left'] {
    left: var(--beyond);
  }
  .grip[data-side='right'] {
    left: calc(100% - var(--beyond));
  }
  .grip::after {
    content: '';
    box-sizing: border-box;
    width: 8px;
    height: 18px;
    border: 1.5px solid var(--accent);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  :global([data-touch]) .grip {
    --wide: var(--touch-target);
    height: var(--touch-target);
  }
</style>
