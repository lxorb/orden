<script lang="ts">
  import { type FarScene, paintFar } from './far'
  import { repaints } from '../../repaints/src/api'
  import { pixelRatio } from '../../ui-controls/src/api'

  const scene: Omit<FarScene, 'ratio'> = $props()
  let element = $state<HTMLCanvasElement>()
  let frame = 0
  let painted = false
  $effect(() => {
    const now = { ...scene, ratio: Math.min(3, pixelRatio.now), repaint: repaints.now }
    const on = element
    if (!on) return
    const paint = () => paintFar(on, now)
    if (!painted) {
      painted = true
      paint()
      return
    }
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(paint)
  })
  $effect(() => () => cancelAnimationFrame(frame))
</script>

<canvas
  class="far"
  bind:this={element}
  style:width="{scene.width}px"
  style:height="{scene.height}px"
  data-far
  aria-hidden="true"
></canvas>

<style>
  .far {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
  }
</style>
