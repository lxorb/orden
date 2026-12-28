<script lang="ts">
  import { LongList } from '../../src/lib/windows/src/api'

  interface Props {
    items: readonly string[]
    tall?: (line: number) => number
    across?: number
    stays?: readonly number[]
  }
  const { items: given, tall = () => 20, across = 1, stays = [] }: Props = $props()
  let items = $derived(given)
  export const lose = (item: string) => (items = items.filter((one) => one !== item))
  export const long = new LongList({
    items: () => items,
    key: (item) => item,
    height: () => tall,
    across: () => across,
    stays: () => stays,
  })
</script>

<ul {@attach long.follow} style:padding-block="{long.above}px {long.below}px">
  {#each long.drawn as { item, key, row } (key)}
    <li {...row}><button>{item}</button><button>More</button></li>
  {/each}
</ul>
