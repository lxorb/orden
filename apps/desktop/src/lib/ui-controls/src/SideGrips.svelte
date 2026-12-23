<script lang="ts">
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
  function pulls(grip: HTMLElement, grows: 1 | -1) {
    let held: { id: number; x: number; y: number; was: { x: number; width: number }; run: string } | null = null
    const down = (event: PointerEvent) => {
      event.stopPropagation()
      event.preventDefault()
      if (held || event.button !== 0) return
      held = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        was: { x: box.x, width: box.width },
        run: `wide:${String(event.timeStamp)}`,
      }
      grip.setPointerCapture(event.pointerId)
    }
    const move = (event: PointerEvent) => {
      if (held?.id !== event.pointerId) return
      event.stopPropagation()
      const across = (event.clientX - held.x) * Math.cos(turn) + (event.clientY - held.y) * Math.sin(turn)
      const width = Math.max(least, Math.round(held.was.width + grows * across * unit))
      onwide({ x: grows > 0 ? held.was.x : held.was.x + held.was.width - width, width }, held.run)
    }
    const up = (event: PointerEvent) => {
      if (held?.id !== event.pointerId) return
      event.stopPropagation()
      held = null
    }
    const still = (event: Event) => {
      event.stopPropagation()
      event.preventDefault()
    }
    const leaving = new AbortController()
    const { signal } = leaving
    grip.addEventListener('pointerdown', down, { signal })
    grip.addEventListener('pointermove', move, { signal })
    grip.addEventListener('pointerup', up, { signal })
    grip.addEventListener('pointercancel', up, { signal })
    grip.addEventListener('mousedown', still, { signal })
    grip.addEventListener('dblclick', still, { signal })
    return { destroy: () => leaving.abort() }
  }
</script>

{#each SIDES as one (one.side)}
  <div
    class="grip"
    data-side={one.side}
    use:pulls={one.grows}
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
