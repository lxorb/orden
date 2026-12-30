<script lang="ts">
  import { Mascot } from '../../mascot/src/api'
  import { region, whileShown } from '../../platform/src/api'
  import { compacting, lasted } from './chat-parts'

  const { id }: { id: string } = $props()
  const under = $derived(compacting.of(id))
  let now = $state(Date.now())
  whileShown(1000, () => (now = Date.now()))
</script>

<div class="thinking">
  <span class="mascot" aria-hidden="true"><Mascot mood="thinking" size={24} endless /></span>
  {#if under}
    <div class="under">
      <p class="orden-quiet">Compacting <span role="timer">{lasted(now - under.since, region())}</span></p>
      {#if under.share !== null}
        <div
          class="orden-meter"
          role="progressbar"
          aria-label="Compacting"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(under.share * 100)}
        >
          <div class="orden-meter-fill" style:width="{under.share * 100}%"></div>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .thinking {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) 0;
  }
  .mascot {
    flex: none;
    display: flex;
  }
  .under {
    display: grid;
    gap: var(--space-half);
  }
  p {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
