<script lang="ts">
  import { dropOver, message } from '../../ui-kit/src/api'
  import { onMount } from 'svelte'
  import { type CropBox, Cropper, middleBox, MOST_ZOOM, Sheet, zoomedBox, zoomOf } from '../../ui-controls/src/api'
  import { InOrder, quietly } from '../../platform/src/api'
  import { faceMaking } from '../../accounts/src/api'
  import { wearFace } from '../../profiles/src/api'

  const {
    source,
    onclose,
  }: {
    source: { file: Blob } | { camera: true }
    onclose: () => void
  } = $props()
  const EMPTY = { width: 1, height: 1 }
  const MIDDLE = { x: 0.5, y: 0.5 }
  const pictures = new InOrder()
  let made: Awaited<ReturnType<typeof faceMaking>> | null = null
  let bitmap = $state<ImageBitmap | null>(null)
  let turns = $state(0)
  let picture = $state<HTMLCanvasElement | null>(null)
  let box = $state<CropBox>(middleBox(EMPTY, 1))
  let busy = $state(false)
  let wrong = $state<string | null>(null)
  let stream = $state<MediaStream | null>(null)
  let stopCamera: () => void = () => undefined
  let video = $state<HTMLVideoElement>()
  const size = $derived(picture ?? EMPTY)
  const zoom = $derived(zoomOf(box, size))
  async function take(file: Blob) {
    const newest = pictures.ask()
    wrong = null
    try {
      made ??= await faceMaking()
      const decoded = await made.decode(file)
      if (!newest()) {
        decoded.close()
        return
      }
      stopCamera()
      bitmap?.close()
      bitmap = decoded
      turns = 0
      picture = made.prepared(decoded, 0)
      box = middleBox(picture, 1)
    } catch (error) {
      if (newest()) wrong = message(error, 'that picture could not be opened')
    }
  }
  function turn() {
    if (!bitmap || !made) return
    turns = (turns + 1) % 4
    const kept = zoom
    picture = made.prepared(bitmap, turns)
    box = zoomedBox(middleBox(picture, 1), kept, MIDDLE, picture)
  }
  async function keep() {
    if (!picture || busy) return
    const close = onclose
    busy = true
    wrong = null
    try {
      await wearFace(picture, { left: box.left, top: box.top, side: box.width })
      close()
    } catch (error) {
      wrong = message(error, 'that did not work')
    } finally {
      busy = false
    }
  }
  function openCamera(): () => void {
    const opening = navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 } },
      audio: false,
    })
    opening.then(
      (opened) => (stream = opened),
      (error: unknown) => (wrong = message(error, 'the camera could not be opened')),
    )
    return () => {
      stream = null
      const stopped = opening.then((opened) => {
        for (const track of opened.getTracks()) track.stop()
        stream = null
      })
      stopped.catch(quietly)
    }
  }
  async function shutter() {
    if (!video?.videoWidth) return
    const frame = document.createElement('canvas')
    frame.width = video.videoWidth
    frame.height = video.videoHeight
    const context = frame.getContext('2d')
    if (!context) return
    context.translate(frame.width, 0)
    context.scale(-1, 1)
    context.drawImage(video, 0, 0)
    const blob = await new Promise<Blob | null>((done) => {
      frame.toBlob(done, 'image/png')
    })
    if (blob) await take(blob)
  }
  $effect(() => {
    if (video && stream) video.srcObject = stream
  })
  onMount(() => {
    if ('file' in source) void take(source.file)
    else stopCamera = openCamera()
    return () => {
      pictures.past()
      stopCamera()
      bitmap?.close()
    }
  })
  function given(files: FileList | null | undefined) {
    const file = [...(files ?? [])].find((one) => one.type.startsWith('image/'))
    if (file) void take(file)
  }
  function shows(host: HTMLElement, canvas: HTMLCanvasElement) {
    host.replaceChildren(canvas)
    return {
      update(next: HTMLCanvasElement) {
        host.replaceChildren(next)
      },
    }
  }
</script>

<svelte:window
  onpaste={(event: ClipboardEvent) => {
    given(event.clipboardData?.files)
  }}
/>

<Sheet source="app" open title="Profile picture" {onclose}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="stage"
    use:dropOver={(event) => event.preventDefault()}
    ondrop={(event) => {
      event.preventDefault()
      given(event.dataTransfer?.files)
    }}
    onkeydown={(event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      void keep()
    }}
  >
    <Cropper
      label="Profile picture"
      {size}
      {box}
      onbox={(next: CropBox) => (box = next)}
      ratio={1}
      face
      ready={!!picture && !stream}
    >
      {#if stream}
        <video class="live" bind:this={video} autoplay playsinline muted></video>
      {:else if picture}
        <div class="shown" use:shows={picture}></div>
      {/if}
    </Cropper>

    {#if stream}
      <button class="orden-button shutter" onclick={() => void shutter()}>Take photo</button>
    {:else}
      <div class="controls">
        <input
          class="orden-slider zoom"
          type="range"
          min="1"
          max={MOST_ZOOM}
          step="0.01"
          value={zoom}
          aria-label="Zoom"
          style:--fill="{((zoom - 1) / (MOST_ZOOM - 1)) * 100}%"
          disabled={!picture}
          oninput={(event) => (box = zoomedBox(box, Number(event.currentTarget.value), MIDDLE, size))}
        />
        <button class="orden-glyph" title="Rotate" aria-label="Rotate" disabled={!picture} onclick={turn}>
          <svg viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.6-3.7" /><path d="M13 2.5v3h-3" /></svg>
        </button>
      </div>
    {/if}

    {#if wrong}<p class="wrong">{wrong}</p>{/if}
  </div>

  {#snippet foot()}
    <button class="orden-button" disabled={!picture || busy || !!stream} onclick={() => void keep()}>Keep</button>
  {/snippet}
</Sheet>

<style>
  .stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) 0 var(--space-3);
  }
  .shown {
    height: 100%;
  }
  .live {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transform: scaleX(-1);
  }
  .controls {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 240px;
  }
  .zoom {
    flex: 1;
  }
  .wrong {
    margin: 0;
    color: var(--danger);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
</style>
