<script lang="ts">
  import type { FileRef } from '@orden/chats'
  import { whenQuiet } from '../../../platform/src/api'
  import { pixelRatio } from '../../../ui-controls/src/api'
  import { isVideo, stretched } from './media'
  import { previewAnew } from './prepare'
  import { fileUrl } from './urls.svelte'

  const RESTS = 200
  const { chat, file }: { chat: string; file: FileRef } = $props()
  let image = $state<HTMLImageElement>()
  let naturalWidth = $state(0)
  let naturalHeight = $state(0)
  let clientWidth = $state(0)
  let clientHeight = $state(0)
  let needed = $state<string>()
  const first = $derived(file.preview ?? (isVideo(file) ? null : file.hash))
  const sharp = $derived(needed === file.hash ? fileUrl(chat, needed, previewAnew(file)) : null)
  const src = $derived(sharp ?? (first ? fileUrl(chat, first) : null))
  const blurred = $derived.by(() => {
    if (!file.preview || isVideo(file)) return false
    const drawn = { width: naturalWidth, height: naturalHeight }
    return stretched(file, drawn, { width: clientWidth, height: clientHeight }, pixelRatio.now)
  })
  $effect(() => {
    if (!image || !blurred) return
    const { hash } = file
    const rested = whenQuiet(() => (needed = hash), RESTS)
    const seen = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting) rested()
      else rested.cancel()
    })
    seen.observe(image)
    return () => {
      rested.cancel()
      seen.disconnect()
    }
  })
</script>

<img
  class="orden-fills"
  {src}
  alt=""
  draggable="false"
  loading="lazy"
  decoding="sync"
  bind:this={image}
  bind:naturalWidth
  bind:naturalHeight
  bind:clientWidth
  bind:clientHeight
/>
