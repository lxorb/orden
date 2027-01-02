<script lang="ts" generics="Hit extends object | string">
  import { FindBar } from '../../reading/src/api'
  import { shortcuts } from '../../shortcuts/src/api'

  const {
    asked,
    term,
    hits,
    picked,
    first = 0,
    unread = false,
    marking,
    onmarking,
    onroom,
    onterm,
    onpick,
    onclose,
  }: {
    asked: object
    term: string
    hits: { length: number; at: (index: number) => Hit | undefined; indexOf: (hit: Hit) => number }
    picked: Hit | null
    first?: number
    unread?: boolean
    marking?: boolean
    onmarking?: (on: boolean) => void
    onroom: (room: number) => void
    onterm: (term: string) => void
    onpick: (hit: Hit) => void
    onclose: () => void
  } = $props()
  let host = $state<HTMLElement>()
  let tall = $state(0)
  $effect(() => {
    if (host) onroom(host.offsetTop + tall)
  })
  $effect(() => () => onroom(0))
  const at = $derived(picked === null ? -1 : hits.indexOf(picked))
  function field(): HTMLInputElement | null {
    return host?.querySelector<HTMLInputElement>('input.query') ?? null
  }
  function go(step: number) {
    const from = at < 0 ? first : at
    const hit = hits.at((from + step + hits.length) % hits.length)
    if (hit !== undefined) onpick(hit)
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
  bind:offsetHeight={tall}
  onkeydown={onKey}
  onpointerdown={(event) => event.stopPropagation()}
  onpointermove={(event) => event.stopPropagation()}
  onpointerup={(event) => event.stopPropagation()}
>
  <FindBar
    {asked}
    query={term}
    count={hits.length}
    current={at < 0 ? first : at}
    {unread}
    {marking}
    {onmarking}
    floating
    onquery={onterm}
    onstep={go}
    {onclose}
  />
</div>

<style>
  .find {
    position: absolute;
    top: calc(var(--space-2) + var(--inset-top, 0px) + var(--corner-row));
    inset-inline-end: calc(var(--space-2) + var(--head-room));
    z-index: var(--z-bars);
    width: min(26rem, calc(100% - 2 * var(--space-2) - var(--head-room)));
  }
</style>
