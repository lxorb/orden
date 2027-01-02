<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte'
  import { cameraWheel, Motion } from '../../camera/src/api'
  import { stillness } from '../../platform/src/api'
  import { within } from './colour-pick'
  import {
    type CropBox,
    type Grip,
    gripAt,
    MOST_ZOOM,
    movedBox,
    type PictureSize,
    type Point,
    resizedBox,
    zoomedBox,
    zoomOf,
  } from './crop'

  const {
    label,
    size,
    box,
    ratio = null,
    face = false,
    ready = true,
    onbox,
    children,
  }: {
    label: string
    size: PictureSize
    box: CropBox
    ratio?: number | null
    face?: boolean
    ready?: boolean
    onbox: (box: CropBox) => void
    children: Snippet
  } = $props()
  const FINGER_REACH = 22
  const POINTER_REACH = 10
  const LEAST = 24
  const ARROWS: Record<string, Point | undefined> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  }
  const shown = $derived(face ? box : { left: 0, top: 0, width: size.width, height: size.height })
  const put = ({ left, top, width, height }: CropBox) => {
    const [across, down] = [100 / shown.width, 100 / shown.height]
    return `left: ${(left - shown.left) * across}%; top: ${(top - shown.top) * down}%; width: ${width * across}%; height: ${height * down}%`
  }
  let pane: HTMLElement
  let cursor = $state('')
  let down: (Point & { id: number })[] = []
  let start: { box: CropBox; at: Point; grip: Grip } | null = null
  let pinch: { distance: number; zoom: number } | null = null
  const scale = () => pane.getBoundingClientRect().width / shown.width
  const least = () => (face ? Math.min(size.width, size.height) / MOST_ZOOM : LEAST / scale())
  const grown = (from: CropBox, grip: Grip, by: Point) => resizedBox(from, grip, by, size, { ratio, least: least() })
  const apart = () => {
    const [a, b] = down
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
  function gripUnder(event: PointerEvent): Grip | null {
    if (face) return { x: 0, y: 0 }
    const rect = pane.getBoundingClientRect()
    const by = scale()
    const at = { x: (event.clientX - rect.left) / by, y: (event.clientY - rect.top) / by }
    return gripAt(at, box, (event.pointerType === 'mouse' ? POINTER_REACH : FINGER_REACH) / by)
  }
  function cursorFor(grip: Grip | null): string {
    if (!grip || face) return ''
    if (grip.x && grip.y) return grip.x === grip.y ? 'nwse-resize' : 'nesw-resize'
    return grip.x ? 'ew-resize' : grip.y ? 'ns-resize' : 'move'
  }
  function pressed(event: PointerEvent) {
    motion.stop()
    if (event.button !== 0 || (!face && down.length)) return
    const grip = gripUnder(event)
    if (!grip) return
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    const at = { x: event.clientX, y: event.clientY }
    down.push({ id: event.pointerId, ...at })
    start = { box, at, grip }
    pinch = down.length === 2 ? { distance: apart(), zoom: zoomOf(box, size) } : null
  }
  function dragged(event: PointerEvent) {
    const finger = down.find((one) => one.id === event.pointerId)
    if (!start || !finger) {
      cursor = cursorFor(gripUnder(event))
      return
    }
    const now = { x: event.clientX, y: event.clientY }
    Object.assign(finger, now)
    if (pinch) {
      onbox(zoomedBox(box, pinch.zoom * (apart() / pinch.distance), { x: 0.5, y: 0.5 }, size))
      return
    }
    const by = scale() * (face ? -1 : 1)
    const moved = { x: (now.x - start.at.x) / by, y: (now.y - start.at.y) / by }
    onbox(start.grip.x || start.grip.y ? grown(start.box, start.grip, moved) : movedBox(start.box, moved, size))
  }
  function lifted(event: PointerEvent) {
    down = down.filter((one) => one.id !== event.pointerId)
    pinch = null
    const [at] = down
    start = at ? { box, at, grip: { x: 0, y: 0 } } : null
  }
  const motion = new Motion<Point>({
    camera: () => ({ x: 0, y: 0, scale: zoomOf(box, size) }),
    zoom: (at, by) => onbox(zoomedBox(box, zoomOf(box, size) * by, at, size)),
    limit: (zoom) => within(zoom, 1, MOST_ZOOM),
    still: stillness,
  })
  onDestroy(() => motion.stop())
  const wheels = (node: HTMLElement) =>
    cameraWheel(node, {
      scrolls: 'zoom',
      takes: () => face,
      zoom: (event, by, ease) => {
        const rect = pane.getBoundingClientRect()
        const at = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
        motion.zoom(at, by, ease)
      },
    })
  function stepped(event: KeyboardEvent) {
    const arrow = ARROWS[event.key]
    if (!arrow) return
    event.preventDefault()
    const step = Math.max(size.width, size.height) / 100
    const by = { x: arrow.x * step, y: arrow.y * step }
    onbox(event.shiftKey ? grown(box, { x: arrow.x ? 1 : 0, y: arrow.y ? 1 : 0 }, by) : movedBox(box, by, size))
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="field"
  class:face
  role="group"
  aria-label={label}
  tabindex="0"
  data-lands
  inert={!ready}
  style:cursor={cursor || undefined}
  style:--aspect={size.width / size.height}
  onpointerdown={pressed}
  onpointermove={dragged}
  onpointerup={lifted}
  onpointercancel={lifted}
  {@attach wheels}
  onkeydown={stepped}
>
  <div class="window" bind:this={pane}>
    <div class="picture" style={put({ left: 0, top: 0, width: size.width, height: size.height })}>
      {@render children()}
    </div>
    <div class="frame" style={put(box)}>
      {#if !face}
        <span class="corner"></span>
        <span class="corner right"></span>
        <span class="corner low"></span>
        <span class="corner right low"></span>
      {/if}
    </div>
  </div>
</div>

<style>
  .field {
    flex: none;
    width: min(100%, min(44dvh, 26rem) * var(--aspect) + 2 * var(--space-3));
    padding: var(--space-3);
    outline: none;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .window {
    position: relative;
    width: 100%;
    aspect-ratio: var(--aspect);
    overflow: hidden;
    background: var(--surface-3);
  }
  .face {
    width: auto;
    padding: 0;
    cursor: grab;
  }
  .face:active {
    cursor: grabbing;
  }
  .face .window {
    width: 240px;
    aspect-ratio: 1;
    border-radius: var(--radius-md);
  }
  .picture {
    position: absolute;
    pointer-events: none;
  }
  .picture :global(canvas),
  .picture :global(img) {
    display: block;
    width: 100%;
    max-width: none;
    height: 100%;
  }
  .frame {
    position: absolute;
    color: rgb(255 255 255 / 0.85);
    outline: 2px solid;
    outline-offset: -2px;
    box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.45);
    pointer-events: none;
  }
  .face .frame {
    border-radius: 50%;
  }
  .field:focus-visible .frame {
    outline-color: var(--accent);
  }
  .corner {
    position: absolute;
    top: 0;
    left: 0;
    width: 16px;
    height: 16px;
    max-width: 50%;
    max-height: 50%;
    border: 0 solid var(--accent);
    border-width: 4px 0 0 4px;
  }
  .corner.right {
    right: 0;
    left: auto;
    border-width: 4px 4px 0 0;
  }
  .corner.low {
    top: auto;
    bottom: 0;
    border-width: 0 0 4px 4px;
  }
  .corner.right.low {
    border-width: 0 4px 4px 0;
  }
  :global([data-touch]) .corner {
    width: 24px;
    height: 24px;
  }
</style>
