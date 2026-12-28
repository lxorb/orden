<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { dur, fade, invoke } from '../../platform/src/api'
  import { hear, layer } from '../../ui-kit/src/api'
  import { extensions, type Popped } from './extensions.svelte'

  const { popped, right, from }: { popped: Popped; right: number; from?: HTMLElement | null } = $props()
  let size = $state.raw<{ width: number; height: number } | null>(null)
  let inside = $state<HTMLElement>()
  let bubble = $state<HTMLElement>()
  let label: string | null = null
  $effect(() =>
    layer(
      'outside',
      true,
      () => extensions.close(popped),
      () => [bubble],
      untrack(() => from) ?? undefined,
      true,
    ),
  )
  function place() {
    const box = inside?.getBoundingClientRect()
    if (!box) return
    void invoke('extension_popup_place', {
      rect: { x: box.x, y: box.y, width: box.width, height: box.height },
    })
  }
  onMount(() => {
    const own = popped
    let gone = false
    let unlisten: (() => void) | null = null
    void import('../../windows/src/api')
      .then(({ hearHere }) =>
        hearHere('orden://extension-popup', (said) => {
          size = extensions.heardPopup(own, said) ?? size
        }),
      )
      .then((stop) => {
        if (gone) stop()
        else unlisten = stop
      })
      .catch(() => undefined)
    void extensions
      .build(own, () => {
        const box = gone ? null : inside?.getBoundingClientRect()
        return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
      })
      .then((built) => (label = built))
    const unheard = hear(window, { resize: place })
    return () => {
      gone = true
      unlisten?.()
      unheard()
      if (label) void invoke('extension_popup_close', { label }).catch(() => undefined)
    }
  })
  $effect(() => {
    if (size) requestAnimationFrame(place)
  })
</script>

<div
  bind:this={bubble}
  class="popup orden-bubble"
  class:sized={size !== null}
  style:right="{right}px"
  role="dialog"
  transition:fade={{ duration: dur(120) }}
>
  <div
    bind:this={inside}
    class="inside"
    style:width="{size?.width ?? 25}px"
    style:height="{size?.height ?? 25}px"
  ></div>
</div>

<style>
  .popup {
    position: absolute;
    top: 100%;
    z-index: var(--z-float);
    max-width: none;
    padding: 0;
    overflow: hidden;
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .popup.sized {
    opacity: 1;
  }
  .inside {
    max-width: 800px;
    max-height: 600px;
    background: var(--bg);
  }
</style>
