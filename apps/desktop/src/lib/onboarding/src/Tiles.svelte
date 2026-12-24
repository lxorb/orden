<script lang="ts" generics="One extends Brand">
  import type { Snippet } from 'svelte'
  import type { Brand } from './catalog'
  import type { Picking } from './picking.svelte'
  import SearchField from './SearchField.svelte'
  import Tile from './Tile.svelte'

  interface Props {
    pick: Picking<One>
    label: string
    other: Snippet
    known: (one: One) => boolean
    children?: Snippet
  }
  const { pick, label, other, known, children }: Props = $props()
</script>

{#if !pick.others}
  <div class="grid rise" role="radiogroup" aria-label={label}>
    {#each pick.main as one (one.id)}
      <Tile {...one} checked={pick.id === one.id} onpick={pick.take} />
    {/each}
    <Tile name="Other" glyph={other} onpick={() => pick.turn(true)} />
  </div>
{:else}
  <div class="o-pane pane-in">
    <SearchField of={pick} {label} />
    <div class="scroll">
      <div class="grid" role="radiogroup" aria-label={label}>
        {#each pick.found as one (one.id)}
          <Tile {...one} later={known(one) ? '' : 'Not yet'} checked={pick.id === one.id} onpick={pick.take} />
        {/each}
        {#if pick.asked}
          <Tile {...pick.asked} later="Request" checked={pick.id === pick.asked.id} onpick={pick.take} />
        {/if}
        {@render children?.()}
      </div>
    </div>
  </div>
{/if}

<style>
  .grid {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-3);
  }
  .scroll {
    max-height: min(40vh, 330px);
    overflow-y: auto;
    margin: calc(-1 * var(--space-1));
    --fade: calc(var(--space-5) + var(--space-1));
    mask-image: linear-gradient(black calc(100% - var(--fade)), transparent);
  }
  .scroll .grid {
    width: auto;
    margin: var(--space-1) var(--space-1) var(--fade);
  }
  @media (max-width: 640px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2);
    }
  }
</style>
