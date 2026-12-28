<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { pictureBytes, sha256, quietly } from '../../platform/src/api'
  import { type CropBox, Cropper, middleBox, type PictureSize, Segmented, Sheet } from '../../ui-controls/src/api'
  import { message, readable } from '../../ui-kit/src/api'
  import { picturesFound, storeBeside } from '../../workspace/src/api'
  import { cut, wholePixels } from './cut'

  const {
    address,
    size,
    notePath,
    place,
    onclose,
  }: {
    address: string
    size: PictureSize
    notePath: string
    place: (stored: string, size: PictureSize) => boolean
    onclose: () => void
  } = $props()
  const SHAPES = [
    { label: 'Free', value: null },
    { label: '1:1', value: 1 },
    { label: '4:3', value: 4 / 3 },
    { label: '16:9', value: 16 / 9 },
  ]
  const UNOPENED = 'that picture could not be opened'
  let url = $state<string>()
  let type: string | null = null
  let image = $state<HTMLImageElement>()
  let ready = $state(false)
  let ratio = $state<number | null>(null)
  let box = $state<CropBox>(untrack(() => ({ left: 0, top: 0, ...size })))
  let stage: HTMLElement
  let busy = $state(false)
  let wrong = $state<string | null>(null)
  let gone = false
  const cutting = $derived(wholePixels(box))
  const less = $derived(cutting.width < size.width || cutting.height < size.height)
  onMount(() => {
    void open().catch((error: unknown) => {
      quietly(error)
      wrong = UNOPENED
    })
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
  })
  async function open() {
    const [blob, { pictureType }] = await Promise.all([pictureBytes(address), picturesFound()])
    if (!blob) throw new Error(UNOPENED)
    type = pictureType(new Uint8Array(await blob.slice(0, 16).arrayBuffer()))
    if (!gone) url = URL.createObjectURL(blob)
  }
  function shape(chosen: number | null) {
    ratio = chosen
    if (chosen !== null) box = middleBox(size, chosen)
  }
  async function crop() {
    if (!image || !ready || !less || busy) return
    busy = true
    wrong = null
    const [note, putIn] = [notePath, place]
    try {
      const made = await cut(image, cutting, type)
      const bytes = await made.arrayBuffer()
      const extension = made.type === 'image/jpeg' ? 'jpg' : made.type.slice('image/'.length)
      const stored = await storeBeside(bytes, note, `${(await sha256(bytes)).slice(0, 16)}.${extension}`)
      if (gone || !readable({ path: note })) return
      if (stored === null || !putIn(stored, cutting)) throw new Error('that did not work')
      onclose()
    } catch (error) {
      wrong = message(error, 'that did not work')
    } finally {
      busy = false
    }
  }
</script>

<svelte:window
  onkeydown={(event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !stage.contains(event.target as Node)) return
    event.preventDefault()
    void crop()
  }}
/>

<Sheet source={{ path: notePath }} open title="Crop" {onclose}>
  <div class="stage" bind:this={stage}>
    <Cropper label="Crop" {size} {box} onbox={(next: CropBox) => (box = next)} {ratio} {ready}>
      {#if url}
        <img
          bind:this={image}
          src={url}
          alt=""
          draggable="false"
          onload={() => (ready = true)}
          onerror={() => (wrong = UNOPENED)}
        />
      {/if}
    </Cropper>

    <Segmented label="Shape" options={SHAPES} value={ratio} onpick={shape} />

    {#if wrong}<p class="wrong">{wrong}</p>{/if}
  </div>

  {#snippet foot()}
    <button class="orden-button" disabled={!ready || !less || busy} onclick={() => void crop()}>Crop</button>
  {/snippet}
</Sheet>

<style>
  .stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
  }
  .wrong {
    margin: 0;
  }
</style>
