<script lang="ts">
  import { dur, fade } from '../../platform/src/api'
  import { hang } from '../../ui-kit/src/api'
  import Caps from './Caps.svelte'
  import { tip } from './tips.svelte'
</script>

{#if tip.shown}
  <div
    class="tip orden-bubble"
    role="tooltip"
    use:hang={{ at: tip.shown.at, align: 'middle', gap: 6 }}
    transition:fade={{ duration: dur(90) }}
  >
    <span class="label">{tip.shown.label}</span>
    {#if tip.shown.keys}<Caps shown={tip.shown.keys} />{/if}
  </div>
{/if}

<style>
  .tip {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    pointer-events: none;
  }
  .label {
    white-space: pre-line;
  }
</style>
