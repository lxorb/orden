<script lang="ts">
  import { drags, type Grip } from '../../ui-kit/src/api'

  const {
    box,
    unit,
    turn = 0,
    least,
    onwide,
  }: {
    box: { x: number; y: number; width: number; height: number }
    unit: number
    turn?: number
    least: number
    onwide: (wide: { x: number; width: number }, run: string) => void
  } = $props()
  const SIDES = [
    { side: 'left', grows: -1 },
    { side: 'right', grows: 1 },
  ] as const
  const widens = (grows: 1 | -1): Grip => ({
    alone: true,
    lift(down) {
      const { x, width: was } = box
      const run = `wide:${String(down.timeStamp)}`
      return {
        move({ clientX, clientY }) {
          const across = (clientX - down.clientX) * Math.cos(turn) + (clientY - down.clientY) * Math.sin(turn)
          const width = Math.max(least, Math.round(was + grows * across * unit))
          onwide({ x: grows > 0 ? x : x + was - width, width }, run)
        },
        drop: () => undefined,
        undone: () => onwide({ x, width: was }, run),
      }
    },
  })
  function still(event: Event) {
    event.stopPropagation()
    event.preventDefault()
  }
</script>

{#each SIDES as one (one.side)}
  <div
    class="grip"
    role="presentation"
    data-side={one.side}
    use:drags={widens(one.grows)}
    onpointerdown={still}
    onmousedown={still}
    ondblclick={still}
    style:left="{one.side === 'left' ? box.x : box.x + box.width}px"
    style:top="{box.y + box.height / 2}px"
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
  :global([data-touch]) .grip {
    width: var(--touch-target);
    height: var(--touch-target);
  }
</style>
