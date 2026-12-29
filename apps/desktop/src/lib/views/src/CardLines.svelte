<script lang="ts">
  import type { Row } from '@orden/bases'
  import type { Snippet } from 'svelte'
  import { LongList } from '../../windows/src/api'
  import { carriedIn } from './drag.svelte'
  import { rowKey } from './list-items'

  const {
    rows,
    props,
    children,
  }: {
    rows: readonly Row[]
    props: (row: Row) => number
    children: Snippet<[LongList<Row>]>
  } = $props()
  let across = $state(1)
  let prop = $state(20)
  const most = $derived(
    Array.from({ length: Math.ceil(rows.length / across) }, (_, line) =>
      rows.slice(line * across, (line + 1) * across).reduce((most, row) => Math.max(most, props(row)), 0),
    ),
  )
  const endOf = (one: Element) => one.getBoundingClientRect().bottom
  function bare(list: HTMLElement): number {
    const grid = getComputedStyle(list)
    across = grid.gridTemplateColumns.split(' ').length
    const said = list.querySelector('.title + .prop')
    if (said?.previousElementSibling) prop = endOf(said) - endOf(said.previousElementSibling) || prop
    const title = list.querySelector('[data-row]:not([data-away]) > .title')
    const box = title?.parentElement
    if (!title || !box) return 0
    const { paddingBottom, borderBottomWidth } = getComputedStyle(box)
    const under = [paddingBottom, borderBottomWidth, grid.rowGap].map((one) => Number.parseFloat(one) || 0)
    return under.reduce((sum, one) => sum + one, endOf(title) - box.getBoundingClientRect().top)
  }
  const long = new LongList({
    items: () => rows,
    key: rowKey,
    height: (row) => (line) => (row || 40) + (most[line] ?? 0) * prop,
    row: bare,
    across: () => across,
    stays: () => [carriedIn(rows)],
  })
</script>

{@render children(long)}
