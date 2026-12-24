<script lang="ts">
  import { drags, type Grip } from '../../ui-kit/src/api'
  import { scaledText, type TextNode, withWidth } from '../../plane/src/api'
  import { LEAST_TEXT } from './actions'
  import type { CanvasStore } from './store.svelte'

  const { store, node, unit, turn = 0 }: { store: CanvasStore; node: TextNode; unit: number; turn?: number } = $props()
  const GRIPS = [
    { side: 'left', grows: -1, across: 0, down: 0.5 },
    { side: 'right', grows: 1, across: 1, down: 0.5 },
    { side: 'corner', grows: 1, across: 1, down: 1 },
  ] as const
  type Side = (typeof GRIPS)[number]['side']
  const pulls = (side: Side, grows: 1 | -1): Grip => ({
    alone: true,
    lift(down) {
      const was = node
      const run = `wide:${String(down.timeStamp)}`
      const put = (width: number) =>
        store.edit((canvas) => {
          if (side === 'corner') return scaledText(canvas, was, width)
          return withWidth(canvas, was.id, { x: side === 'left' ? was.x + was.width - width : was.x, width })
        }, run)
      return {
        move({ clientX, clientY }) {
          const across = (clientX - down.clientX) * Math.cos(turn) + (clientY - down.clientY) * Math.sin(turn)
          put(Math.max(LEAST_TEXT, Math.round(was.width + grows * across * unit)))
        },
        drop: () => undefined,
        undone: () => put(was.width),
      }
    },
  })
  function still(event: Event) {
    event.stopPropagation()
    event.preventDefault()
  }
</script>

{#each GRIPS as { side, grows, across, down } (side)}
  <div
    class="grip"
    role="presentation"
    data-side={side}
    use:drags={pulls(side, grows)}
    onpointerdown={still}
    onmousedown={still}
    ondblclick={still}
    style:left="{node.x + node.width * across}px"
    style:top="{node.y + node.height * down}px"
    style:scale={unit}
  ></div>
{/each}

<style>
  .grip {
    position: absolute;
    z-index: var(--z-grip);
    width: 24px;
    height: 28px;
    translate: -50% -50%;
    display: grid;
    place-items: center;
    cursor: ew-resize;
    touch-action: none;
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
  .grip[data-side='corner'] {
    width: 24px;
    height: 24px;
    cursor: nwse-resize;
  }
  .grip[data-side='corner']::after {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  :global([data-touch]) .grip {
    width: var(--touch-target);
    height: var(--touch-target);
  }
</style>
