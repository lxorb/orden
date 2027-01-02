<script lang="ts">
  import { feedback } from '../../feedback/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { modes } from '../../modes/src/api'
  import { quietly } from '../../platform/src/api'
  import { LogoTile } from '../../sign-in/src/api'
  import Screen from './Screen.svelte'
  import { setup } from './setup-state.svelte'

  const sent = $state<Record<number, 'sending' | 'sent' | undefined>>({})
  async function report(id: number, text: string) {
    sent[id] = 'sending'
    sent[id] = await feedback.send(text).then(() => 'sent' as const, quietly)
  }
</script>

{#snippet head()}
  <LogoTile size={112} assemble class="rise" />
  <div class="welcome rise">Welcome to <em>Orden</em></div>
  <div class="rise"><Mascot mood="waving" size={40} /></div>
{/snippet}

<Screen {head} primary={{ label: modes.tourSeen ? 'Continue' : 'Show me around', onclick: () => setup.showAround() }}>
  {#if setup.issues.length}
    <div class="orden-flush o-list issues rise">
      {#each setup.issues as issue, id (id)}
        <div class="o-row">
          <span class="warn" aria-hidden="true">
            <svg viewBox="0 0 14 14"
              ><path
                d="M4.6 4.2a2.4 2.4 0 0 1 4.8 0M3.9 5.4h6.2v3.4a3.1 3.1 0 0 1-6.2 0zM7 5.4v6.4M3.9 7.4H1.6M10.1 7.4h2.3M4.2 9.9l-1.9 1.4M9.8 9.9l1.9 1.4M4.4 5.4 2.6 3.8M9.6 5.4l1.8-1.6"
              /></svg
            >
          </span>
          <span class="text">{issue}</span>
          {#if sent[id] === 'sent'}
            <span class="o-done" role="status">Report received</span>
          {:else}
            <button
              class="orden-chip o-end"
              type="button"
              disabled={!!sent[id]}
              aria-busy={!!sent[id]}
              onclick={() => void report(id, issue)}
            >
              Send feedback
            </button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</Screen>

<style>
  .welcome {
    font-size: clamp(40px, 7vw, 72px);
    font-weight: var(--weight-strong);
    letter-spacing: -0.035em;
    line-height: 1.02;
    text-align: center;
    color: var(--text-strong);
  }
  em {
    font-style: normal;
    background: linear-gradient(90deg, #6d8ff0, #a77be6, #e07cc0);
    background-clip: text;
    color: transparent;
  }
  .issues {
    width: min(520px, 100%);
  }
  .warn {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-md);
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--callout-warning) 14%, transparent);
    color: color-mix(in srgb, var(--callout-warning) 40%, var(--text-strong));
    flex: none;
  }
  .warn svg {
    width: 17px;
    height: 17px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.2;
    stroke-linecap: round;
  }
  .text {
    min-width: 0;
    flex: 1;
  }
</style>
