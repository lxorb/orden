<script lang="ts">
  import type { FileRef } from '@orden/chats'
  import { pixelRatio } from '../../../ui-controls/src/api'
  import { isVideo, stretched } from './media'
  import { previewAnew } from './prepare'
  import { fileUrl } from './urls.svelte'

  const { chat, file }: { chat: string; file: FileRef } = $props()
  let image = $state<HTMLImageElement>()
  let naturalWidth = $state(0)
  let naturalHeight = $state(0)
  let clientWidth = $state(0)
  let clientHeight = $state(0)
  let needed = $state<string>()
  const first = $derived(file.preview ?? (isVideo(file) ? null : file.hash))
  const sharp = $derived(needed === file.hash ? fileUrl(chat, needed, (whole) => previewAnew(whole, file)) : null)
  const src = $derived(sharp ?? (first ? fileUrl(chat, first) : null))
  const blurred = $derived.by(() => {
    if (!file.preview || isVideo(file)) return false
    const drawn = { width: naturalWidth, height: naturalHeight }
    return stretched(file, drawn, { width: clientWidth, height: clientHeight }, pixelRatio.now)
  })
  $effect(() => {
    if (!image || !blurred) return
    const { hash } = file
    const seen = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting) needed = hash
    })
    seen.observe(image)
    return () => seen.disconnect()
  })
</script>

<img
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

<style>
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
