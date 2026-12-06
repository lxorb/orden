<script lang="ts">
  import type { Canvas } from '@orden/markdown/canvas'
  import { type Found, matches } from './find'
  import { FindBar } from '../../reading/src/api'
  import { shortcuts } from '../../shortcuts/src/api'

  const {
    canvas,
    hits,
    asked = 0,
    marking,
    onmarking,
    onterm,
    onpick,
    onclose,
  }: {
    canvas: Canvas
    hits?: readonly Found[]
    asked?: number
    marking?: boolean
    onmarking?: (on: boolean) => void
    onterm?: (term: string) => void
    onpick: (id: string) => void
    onclose: () => void
  } = $props()
  let term = $state('')
  let at = $state(-1)
  let host = $state<HTMLElement>()
  const found = $derived(hits ?? matches(canvas, term))
  $effect(() => {
    onterm?.(term)
  })
  const follows = (_value: unknown) => undefined
  function field(): HTMLInputElement | null {
    return host?.querySelector<HTMLInputElement>('input.query') ?? null
  }
  $effect(() => {
    follows(asked)
    field()?.focus()
    field()?.select()
  })
  $effect(() => {
    follows(found.length)
    at = -1
  })
  function go(step: number) {
    if (!found.length) return
    at = at < 0 ? (step > 0 ? 0 : found.length - 1) : (at + step + found.length) % found.length
    const one = found[at]
    if (one) onpick(one.id)
  }
  function onKey(event: KeyboardEvent) {
    if (!shortcuts.pressed('canvas.find', event)) return
    event.preventDefault()
    event.stopPropagation()
    field()?.focus()
    field()?.select()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="find"
  bind:this={host}
  onkeydown={onKey}
  onpointerdown={(event) => event.stopPropagation()}
  onpointermove={(event) => event.stopPropagation()}
  onpointerup={(event) => event.stopPropagation()}
>
  <FindBar
    query={term}
    count={found.length}
    current={at}
    {marking}
    {onmarking}
    floating
    onquery={(typed: string) => (term = typed)}
    onstep={go}
    {onclose}
  />
</div>

<style>
  .find {
    position: absolute;
    top: calc(var(--space-2) + var(--inset-top, 0px));
    inset-inline-end: var(--space-2);
    z-index: var(--z-bars);
    width: min(26rem, calc(100% - 2 * var(--space-2)));
  }
</style>
