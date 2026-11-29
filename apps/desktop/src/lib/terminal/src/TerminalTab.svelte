<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { FindBar } from '../../reading/src/api'
  import { Outward, TurnButton } from '../../ui-controls/src/api'
  import { dur, fly } from '../../platform/src/api'
  import { hostOf } from '@orden/online/urls'
  import OnlineStatus from './online/OnlineStatus.svelte'
  import KeyAsk from './KeyAsk.svelte'
  import type { Tab } from '../../documents/src/api'
  import { sessionOf } from './sessions.svelte'
  import type { Way } from './shells.svelte'
  import { shortcuts } from '../../shortcuts/src/api'
  import { turnable, turnLabel, turnTerminal } from './turn'

  const { tab: given, focused, shown = true }: { tab: Tab; focused: boolean; shown?: boolean } = $props()
  const tab = untrack(() => given)
  const session = sessionOf(tab)
  let place = $state<HTMLElement>()
  onMount(() => {
    if (place)
      void session.attach(
        place,
        untrack(() => focused),
      )
    return () => session.detach()
  })
  $effect(() => {
    const on = shown
    const focus = focused
    untrack(() => session.show(on, focus))
  })
</script>

<div class="terminal" data-region="editor">
  {#if session.finding}
    <FindBar
      query={session.query}
      count={session.found.count}
      current={session.found.at}
      onstep={(by: number) => session.step(by)}
      onclose={() => session.closeFind()}
      onquery={(typed: string) => session.look(typed)}
    />
  {/if}

  <div class="place" class:is-waiting={!session.live} class:turns={turnable(tab)} bind:this={place}></div>
  {#if turnable(tab) && !session.finding}
    <div class="turn">
      <TurnButton
        label={turnLabel(tab)}
        tip={shortcuts.tip(turnLabel(tab), 'tab.flip')}
        onclick={() => turnTerminal(tab)}
      />
    </div>
  {/if}

  {#if session.keyAsk}
    <KeyAsk asking={session.keyAsk} onanswer={(way: Way | null) => session.answer(way)} />
  {/if}

  {#if session.status}
    <OnlineStatus status={session.status} onretry={() => session.retry()} />
  {/if}

  {#if !session.writer}
    <div class="bar" transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}>
      <span class="words note">Typing in another window</span>
      <button type="button" class="take" onclick={() => session.takeOver()}>Take over</button>
    </div>
  {:else if session.offline}
    <div class="bar offline" transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}>
      <button type="button" onclick={() => session.reconnect()}>Reconnect</button>
    </div>
  {:else if session.resumable !== null}
    <div class="bar" transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}>
      <button type="button" onclick={() => session.resume()}>Resume</button>
    </div>
  {:else if session.offered !== null}
    <div class="bar" transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}>
      <button type="button" onclick={() => session.openOffered()}
        ><span class="words">{hostOf(session.offered)}<Outward /></span></button
      >
    </div>
  {/if}
</div>

<style>
  .terminal {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--terminal-ground, var(--bg));
  }
  .place {
    position: relative;
    flex: 1;
    min-height: 0;
    transition: opacity var(--dur-base) var(--ease-out);
  }
  .place.turns {
    margin-inline-end: 32px;
  }
  .turn {
    position: absolute;
    top: var(--space-1);
    inset-inline-end: var(--space-1);
  }
  .place.is-waiting {
    opacity: 0.55;
  }
  .place :global(.orden-terminal) {
    position: absolute;
    inset: var(--space-2) 0 0 var(--space-3);
  }
  .place :global(.xterm) {
    height: 100%;
  }
  .place :global(.xterm-viewport) {
    background-color: transparent;
  }
  .place :global(.orden-echoing .xterm-cursor) {
    box-shadow: none !important;
    outline: none !important;
  }
  .bar {
    position: absolute;
    bottom: var(--space-4);
    left: 50%;
    translate: -50% 0;
    display: flex;
    padding: var(--space-1);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-md);
  }
  .bar button {
    padding: var(--space-1) var(--space-3);
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: default;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .bar .words {
    display: block;
  }
  .bar .take {
    white-space: nowrap;
  }
  .bar .note {
    white-space: nowrap;
    align-self: center;
    padding: 0 var(--space-2) 0 var(--space-3);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  @media (hover: hover) {
    .bar button:hover {
      background: var(--surface-hover);
    }
  }
  .bar button:active {
    background: var(--surface-press);
  }
</style>
