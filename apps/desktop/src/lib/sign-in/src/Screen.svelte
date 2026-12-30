<script lang="ts">
  import type { Snippet } from 'svelte'
  import { showField } from '../../ui-kit/src/api'

  interface Action {
    label: string
    disabled?: boolean
    busy?: boolean
    onclick: () => void
  }
  interface Props {
    title?: string
    primary?: Action | null
    quiet?: Action | null
    head?: Snippet
    children?: Snippet
    back?: (() => void) | null
    waiting?: boolean
  }
  const { title = '', primary = null, quiet = null, head, children, back = null, waiting = false }: Props = $props()
  let body = $state<HTMLElement>()
  function shown() {
    const on = document.activeElement
    if (!body || !(on instanceof HTMLElement) || !body.contains(on)) return
    showField(on, body, body.getBoundingClientRect().bottom)
  }
  function pressed(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !primary || primary.disabled || primary.busy) return
    const on = event.target instanceof Element ? event.target : null
    if (on?.closest('button, input, textarea, [contenteditable]')) return
    event.preventDefault()
    primary.onclick()
  }
</script>

<svelte:window onkeydown={pressed} />

<section class="screen" aria-label={title}>
  <div class="laid">
    <div class="top">
      {#if back}
        <button class="orden-text is-link back" type="button" onclick={back}>
          <svg class="orden-stroked" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          Back
        </button>
      {/if}
    </div>
    <div class="body" bind:this={body} onfocusin={shown}>
      <div class="col">
        {#if head}<div class="head">{@render head()}</div>{/if}
        {#if title}<h1 class="rise">{title}</h1>{/if}
        {#if waiting}<span class="spin" role="status" aria-label="Loading"></span>{/if}
        {@render children?.()}
      </div>
    </div>
    <div class="actions">
      {#if primary}
        <button
          class="orden-button go"
          type="button"
          disabled={(primary.disabled ?? false) || (primary.busy ?? false)}
          aria-busy={primary.busy}
          onclick={primary.onclick}
        >
          {#if primary.busy}<span class="spin" aria-hidden="true"></span>{/if}
          {primary.label}
        </button>
      {/if}
      {#if quiet}
        <button class="orden-button is-quiet skip" type="button" disabled={quiet.disabled} onclick={quiet.onclick}>
          {quiet.label}
        </button>
      {/if}
    </div>
  </div>
</section>

<style>
  .screen {
    position: absolute;
    inset-block: 0 var(--keyboard);
    inset-inline: 0;
    container-type: size;
    padding-block: var(--inset-top) max(0px, var(--inset-bottom) - var(--keyboard));
    padding-inline: max(var(--space-4), var(--inset-left)) max(var(--space-4), var(--inset-right));
  }
  .laid {
    height: 100%;
    display: grid;
    grid-template-rows: auto 1fr auto;
  }
  .top {
    height: 36px;
    margin-top: calc(var(--space-4) + var(--space-1));
    display: flex;
    align-items: center;
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: var(--space-half);
    font-size: var(--text-base);
    min-height: 48px;
    margin-block: -6px;
    padding: var(--space-and-half) var(--space-2) var(--space-and-half) var(--space-half);
    border-radius: var(--radius-md);
  }
  .back svg {
    width: 20px;
    height: 20px;
    stroke-width: 2.4;
  }
  .body {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-height: 0;
    overflow-x: clip;
    overflow-y: auto;
  }
  .col {
    margin-block: auto;
    width: min(520px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
    padding-block: var(--space-2);
  }
  .head {
    display: contents;
  }
  h1 {
    margin: 0;
    font-size: clamp(26px, 4.2vw, 34px);
    line-height: 1.12;
    font-weight: var(--weight-strong);
    letter-spacing: -0.02em;
    color: var(--text-strong);
    text-align: center;
    text-wrap: balance;
  }
  .actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-and-half);
    padding-block: var(--space-3) calc(var(--space-5) + var(--space-1));
  }
  .go {
    min-width: min(320px, 100%);
    height: 50px;
    padding: 0 28px;
    border-radius: var(--radius-lg);
    font-size: 16px;
  }
  .skip {
    color: var(--accent-word);
    font-size: var(--text-base);
  }
  @container (max-height: 420px) {
    .top {
      height: auto;
      margin-top: var(--space-1);
    }
    .head {
      display: none;
    }
    .col {
      gap: var(--space-3);
      padding-block: var(--space-1);
    }
    h1 {
      font-size: var(--text-head);
    }
    .actions {
      flex-flow: row wrap;
      justify-content: center;
      padding-block: var(--space-2);
    }
    .go {
      min-width: min(200px, 100%);
    }
  }
  @container (max-height: 160px) {
    .laid {
      grid-template: 1fr / auto 1fr auto;
      align-items: center;
      gap: var(--space-3);
    }
    .body {
      max-height: 100%;
    }
    .go {
      min-width: 0;
    }
    .skip {
      display: none;
    }
  }
  .spin {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid currentColor;
    border-right-color: transparent;
    animation: turn 0.7s linear infinite;
  }
  @keyframes turn {
    to {
      transform: rotate(1turn);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spin {
      animation: none;
    }
  }
</style>
