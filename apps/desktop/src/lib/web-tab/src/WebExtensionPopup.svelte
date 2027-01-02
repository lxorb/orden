<script lang="ts">
  import { keyboardInApp } from '@orden/contracts'
  import { onMount, untrack } from 'svelte'
  import { dur, fade, invoke } from '../../platform/src/api'
  import { layer } from '../../ui-kit/src/api'
  import { extensions, type Popped, type PopupSize } from './extensions.svelte'
  import { surface } from './surface'

  const { popped, right, from }: { popped: Popped; right: number; from?: HTMLElement | null } = $props()
  let size = $state.raw<PopupSize | null>(null)
  let shown = $state.raw<string | null>(null)
  let bubble = $state<HTMLElement>()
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
  const holds = (id: string) => (holder: HTMLElement) => {
    const page = surface(id)
    holder.append(page)
    keyboardInApp(true)
    page.focus()
  }
  onMount(() => {
    const own = popped
    let gone = false
    let label: string | null = null
    let unlisten: (() => void) | null = null
    const close = () => {
      if (label) void invoke('extension_popup_close', { label }).catch(() => undefined)
    }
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
    void extensions.build(own).then((built) => {
      label = built?.label ?? null
      if (gone) close()
      else shown = built?.surface ?? null
    })
    return () => {
      gone = true
      unlisten?.()
      close()
    }
  })
</script>

<div
  bind:this={bubble}
  class="popup orden-bubble"
  class:sized={size !== null && size.height !== null}
  style:right="{right}px"
  role="dialog"
  transition:fade={{ duration: dur(120) }}
>
  <div
    {@attach shown !== null && holds(shown)}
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
  .inside > :global(embed) {
    display: block;
    width: 100%;
    height: 100%;
    outline: none;
  }
</style>
