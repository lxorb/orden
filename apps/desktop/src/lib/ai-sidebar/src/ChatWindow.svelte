<script lang="ts" generics="T extends ThreadHead">
  import type { Snippet } from 'svelte'
  import { LongList, type Place } from '../../windows/src/api'
  import type { ThreadHead } from '../../ai-providers/src/api'

  interface Props {
    heads: readonly T[]
    role?: 'group'
    from?: number
    row: Snippet<[T, number, Place<T>]>
  }
  const { heads, role, from = 0, row }: Props = $props()
  const LEAST = 28
  const long = new LongList({ items: () => heads, key: (head) => head.id, height: (tall) => tall || LEAST })
  export const reach = (index: number): void => long.reach(index)
</script>

<li class="window" role="presentation">
  <ul {@attach long.follow} {role} style:padding-block="{long.above}px {long.below}px">
    {#each long.drawn as one (one.key)}
      {@render row(one.item, from + one.at, one)}
    {/each}
  </ul>
</li>

<style>
  .window {
    display: block;
  }
  ul {
    position: relative;
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
