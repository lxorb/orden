<script lang="ts">
  import type { Into } from '@orden/contracts'
  import type { Box } from '../../plane/src/api'
  import { holdPaper, type PaperAt } from '../../pdf/src/api'
  import { FileMark } from '../../marks/src/api'
  import { pixelRatio } from '../../ui-controls/src/api'
  import { ShownPaper } from './shown-paper.svelte'

  const {
    file,
    page = 1,
    note,
    root,
    box = null,
    scale = 1,
    seen = null,
  }: {
    file: string
    page?: number
    note: Into
    root: string | null
    box?: Box | null
    scale?: number
    seen?: Box | null
  } = $props()
  let wide = $state(0)
  let tall = $state(0)
  const at: PaperAt = $derived({ file, note, root, card: true })
  const asked = $derived({ at, number: page })
  const shown: ShownPaper = new ShownPaper(
    () => asked,
    () => lies,
  )
  const paper = $derived(shown.paper)
  const fit = $derived(paper && wide && tall ? Math.min(wide / paper.width, tall / paper.height) : 0)
  const lies = $derived.by(() => {
    if (!paper || !fit) return null
    const { width, height } = paper
    const x = box ? box.x + (box.width - width * fit) / 2 : 0
    const y = box ? box.y + (box.height - height * fit) / 2 : 0
    return { x, y, width, height, fit, sharp: fit * scale * pixelRatio.now, seen: box && seen }
  })
  $effect(() => holdPaper(at))
  const name = $derived(file.split(/[\\/]/).pop() ?? file)
</script>

<div class="pdf" aria-label={name} bind:clientWidth={wide} bind:clientHeight={tall}>
  <div
    class="paper"
    style:width={paper && fit ? `${paper.width * fit}px` : '100%'}
    style:height={paper && fit ? `${paper.height * fit}px` : '100%'}
  >
    <canvas {@attach shown.sheet}></canvas>
    {#if shown.part}
      <canvas {@attach shown.close} class="close" class:there={shown.there} style={shown.place}></canvas>
    {/if}
  </div>
  {#if shown.lost}
    <span class="missing">The paper could not be read</span>
  {/if}
  <span class="name"><FileMark mark="pdf" /><span>{name}</span></span>
</div>

<style>
  .pdf {
    position: relative;
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: var(--surface);
  }
  .paper {
    position: relative;
    background: white;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  canvas.close {
    position: absolute;
    opacity: 0;
  }
  canvas.close.there {
    opacity: 1;
  }
  .missing {
    position: absolute;
    inset-inline: 0;
    top: 12px;
    color: var(--muted);
    font: var(--text-sm) / 1.4 var(--font-ui);
    text-align: center;
    user-select: none;
    -webkit-user-select: none;
  }
  .name {
    position: absolute;
    right: 4px;
    bottom: 4px;
    left: 4px;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 4px 6px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    color: var(--text-strong);
    font: var(--text-sm) / 1.2 var(--font-ui);
  }
  .name span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
