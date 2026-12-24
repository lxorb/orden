<script lang="ts">
  import type { Snippet } from 'svelte'
  import { account, ownFace } from '../../accounts/src/api'
  import { Avatar } from '../../faces/src/api'
  import { BackButton, wayBack } from '../../ui-kit/src/api'
  import { BACK_MARK, DOWN_MARK, MORE_MARK } from './marks'

  const {
    title,
    detail = '',
    onswitch,
    onmore,
    onyou,
    actions,
    lead,
  }: {
    title: string
    detail?: string
    onswitch?: ((from: HTMLElement) => void) | undefined
    onmore?: ((from: HTMLElement) => void) | undefined
    onyou?: (() => void) | undefined
    actions?: Snippet | undefined
    lead?: Snippet | undefined
  } = $props()
  const root = !wayBack()
</script>

<header class="head" class:root data-phone-header>
  <BackButton data-phone-back>
    <svg viewBox="0 0 13 13" aria-hidden="true"><path d={BACK_MARK} /></svg>
  </BackButton>
  {@render lead?.()}
  {#if onswitch}
    <button
      type="button"
      class="title switch"
      aria-haspopup="menu"
      data-phone-switch
      onclick={(event) => onswitch(event.currentTarget)}
    >
      <span class="words orden-one-line">{title}</span>
      <svg class="orden-next" viewBox="0 0 13 13" aria-hidden="true"><path d={DOWN_MARK} /></svg>
    </button>
  {:else}
    <h1 class="title" class:two={detail !== ''}>
      <span class="words orden-one-line">{title}</span>{#if detail}<span class="detail orden-one-line">{detail}</span
        >{/if}
    </h1>
  {/if}
  <span class="actions">
    {@render actions?.()}
    {#if onmore}
      <button
        type="button"
        class="orden-glyph"
        aria-label="More"
        aria-haspopup="menu"
        data-phone-more
        onclick={(event) => onmore(event.currentTarget)}
      >
        <svg viewBox="0 0 13 13" aria-hidden="true"><path d={MORE_MARK} /></svg>
      </button>
    {/if}
    {#if onyou}
      <button
        type="button"
        class="you"
        aria-label={account.name ? `${account.name}, settings` : 'Settings'}
        data-phone-you
        onclick={onyou}
      >
        <Avatar face={ownFace()} size={32} />
      </button>
    {/if}
  </span>
</header>

<style>
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--touch-row);
    padding: 0 var(--space-1);
    background: var(--bg);
  }
  .head.root {
    padding-inline-start: var(--space-4);
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
    color: var(--text-strong);
    font: inherit;
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .title.two {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    line-height: var(--leading-row);
  }
  .detail {
    color: var(--muted);
    font-size: var(--text-sm);
    font-weight: var(--weight-row);
  }
  .switch {
    flex: 0 1 auto;
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    margin-inline-start: calc(-1 * var(--space-2));
    border: none;
    border-radius: var(--radius-row);
    background: none;
    -webkit-tap-highlight-color: transparent;
  }
  .switch:active {
    background: var(--surface-press);
  }
  .head.root .actions {
    margin-inline-start: auto;
  }
  .actions {
    flex: none;
    display: flex;
    align-items: center;
  }
  .you {
    display: grid;
    place-items: center;
    width: var(--touch-row);
    height: var(--touch-row);
    padding: 0;
    border: none;
    background: none;
    -webkit-tap-highlight-color: transparent;
    transition: transform var(--dur-fast) var(--ease-spring);
  }
  .you:active {
    transform: scale(0.92);
  }
</style>
