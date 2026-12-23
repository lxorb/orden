<script lang="ts">
  import { alone, workspace } from '../../workspace/src/api'
  import Pane from './Pane.svelte'
  import PaneTree from './PaneTree.svelte'
  import { dividerAt, dividerReach, type Frame, paneIn, type Split, tracks } from '../../panes/src/api'
  import { log, reload } from '../../platform/src/api'

  const { frame }: { frame: Frame } = $props()
  const split = $derived(frame.kind === 'split' ? frame : null)
  const kept = $derived.by(() => {
    const fills = workspace.panes.fills ?? alone.pane
    return split && fills ? split.parts.findIndex((one) => paneIn(one.frame, fills)) : -1
  })
  let host = $state<HTMLElement>()
  let wide = $state(0)
  let tall = $state(0)
  function ends(split: Split, at: number): [number, number] {
    const room = split.along === 'row' ? wide : tall
    if (!room) return [0, 100]
    const [low, high] = dividerReach(split, at, room)
    return [Math.round(low * 100), Math.round(high * 100)]
  }
  let held = $state<number | null>(null)
  let dragging: (() => void) | null = null
  $effect(() => () => dragging?.())
  function grab(event: PointerEvent & { currentTarget: HTMLElement }, split: Split, divider: number) {
    if (event.button !== 0 || !host) return
    held = divider
    const handle = event.currentTarget
    const box = host.getBoundingClientRect()
    const along = split.along
    handle.setPointerCapture(event.pointerId)
    workspace.panes.sliding = split.id
    document.body.style.cursor = along === 'row' ? 'col-resize' : 'row-resize'
    document.body.classList.add('orden-unselectable')
    const move = (moved: PointerEvent) => {
      const room = along === 'row' ? box.width : box.height
      const at = along === 'row' ? moved.clientX - box.left : moved.clientY - box.top
      workspace.panes.resize(split.id, at / room, room, divider)
    }
    const stop = () => {
      if (!dragging) return
      dragging = null
      held = null
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
      handle.removeEventListener('pointercancel', stop)
      document.body.style.cursor = ''
      document.body.classList.remove('orden-unselectable')
      workspace.panes.settle()
    }
    dragging = stop
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
  }
  const SETTLE = 1000
  let rebuiltAt = -SETTLE
  let rebuilding = false
  let lost = $state(false)
  function rebuilt(error: unknown, reset: () => void) {
    console.error(error)
    log('error', `pane failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
    if (rebuilding) return
    if (performance.now() - rebuiltAt < SETTLE) {
      lost = true
      return
    }
    rebuilding = true
    queueMicrotask(() => {
      rebuilding = false
      rebuiltAt = performance.now()
      reset()
    })
  }
  const STEP = 0.05
  function nudge(event: KeyboardEvent, split: Split, at: number) {
    if (!host) return
    const row = split.along === 'row'
    const to = {
      Home: 0,
      End: 1,
      [row ? 'ArrowLeft' : 'ArrowUp']: dividerAt(split, at) - STEP,
      [row ? 'ArrowRight' : 'ArrowDown']: dividerAt(split, at) + STEP,
    }[event.key]
    if (event.key === 'Enter' || event.key === ' ') workspace.panes.equalise(split.id)
    else if (to === undefined) return
    else {
      const box = host.getBoundingClientRect()
      workspace.panes.resize(split.id, to, row ? box.width : box.height, at)
      workspace.panes.settle()
    }
    event.preventDefault()
  }
</script>

{#if split}
  <div
    class="split"
    class:down={split.along === 'column'}
    class:sliding={workspace.panes.sliding === split.id}
    bind:this={host}
    bind:clientWidth={wide}
    bind:clientHeight={tall}
    style:grid-template-columns={split.along === 'row' && kept < 0 ? tracks(split) : undefined}
    style:grid-template-rows={split.along === 'column' && kept < 0 ? tracks(split) : undefined}
  >
    {#each split.parts as { frame: side }, at (side.id)}
      {#if at > 0 && kept < 0}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div
          class="divider"
          class:held={held === at - 1}
          role="separator"
          aria-orientation={split.along === 'row' ? 'vertical' : 'horizontal'}
          aria-label="Pane size"
          aria-valuemin={ends(split, at - 1)[0]}
          aria-valuemax={ends(split, at - 1)[1]}
          aria-valuenow={Math.round(dividerAt(split, at - 1) * 100)}
          tabindex="0"
          title="Drag to resize"
          onpointerdown={(event) => grab(event, split, at - 1)}
          ondblclick={() => workspace.panes.equalise(split.id)}
          onkeydown={(event) => nudge(event, split, at - 1)}
        ></div>
      {/if}

      {#if kept < 0 || kept === at}
        <div class="side"><PaneTree frame={side} /></div>
      {/if}
    {/each}
  </div>
{:else if lost}
  <div class="lost" role="alert">
    <button class="orden-button" onclick={() => void reload()}>Reload</button>
  </div>
{:else if frame.kind === 'pane'}
  <svelte:boundary onerror={rebuilt}>
    <Pane pane={frame} />
  </svelte:boundary>
{/if}

<style>
  .split {
    display: grid;
    flex: 1;
    min-width: 0;
    min-height: 0;
    transition:
      grid-template-columns var(--dur-base) var(--ease-out),
      grid-template-rows var(--dur-base) var(--ease-out);
  }
  .split.sliding {
    transition: none;
  }
  .lost {
    flex: 1;
    display: grid;
    place-items: center;
  }
  .side {
    display: flex;
    min-width: 0;
    min-height: 0;
  }
  .divider {
    position: relative;
    background: var(--chrome-seam) center / 2px 100% no-repeat;
    background-image: linear-gradient(var(--divider-lit, transparent), var(--divider-lit, transparent));
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  .split.down > .divider {
    background-size: 100% 2px;
  }
  .divider::after {
    content: '';
    position: absolute;
    inset: 0 -3px;
    cursor: col-resize;
  }
  .split.down > .divider::after {
    inset: -3px 0;
    cursor: row-resize;
  }
  .divider:hover,
  .divider:focus-visible,
  .divider.held {
    --divider-lit: var(--accent);
  }
</style>
