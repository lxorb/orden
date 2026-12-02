<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import { account, ownFace } from '../../accounts/src/api'
  import { Avatar } from '../../faces/src/api'
  import { statusChoice } from '../../status-choice/src/api'
  import { accentColour, ACCENTS, theme } from '../../theme/src/api'
  import { segmented } from '../../ui-kit/src/api'
  import PhoneHeader from './PhoneHeader.svelte'

  const {
    onback,
    children,
    after,
  }: {
    onback: () => void
    children?: Snippet
    after?: Snippet
  } = $props()
  const SCHEMES = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ] as const
  onMount(() => account.listOnce())
  function leave() {
    onback()
    void account.leave()
  }
</script>

<div class="page" data-phone-you-page>
  <PhoneHeader title="Settings" {onback} />
  <div class="body">
    <section class="card who" aria-label="Account">
      <Avatar face={ownFace()} size={80} />
      <span class="name">{account.user ? (account.name ?? '') : 'Not signed in'}</span>
      {#if account.user?.email}<span class="mail">{account.user.email}</span>{/if}
    </section>
    {#if account.user && account.statusShown}
      <h2 class="orden-section">Status</h2>
      <div class="card" data-phone-status>
        {#await statusChoice() then { default: StatusChoice }}
          <StatusChoice />
        {/await}
      </div>
    {/if}
    <h2 class="orden-section">Appearance</h2>
    <div class="card">
      <div class="line">
        <span>Mode</span>
        <div class="orden-segmented" role="radiogroup" aria-label="Mode" use:segmented>
          {#each SCHEMES as one (one.id)}
            <button
              type="button"
              role="radio"
              class:on={theme.scheme === one.id}
              aria-checked={theme.scheme === one.id}
              data-phone-scheme={one.id}
              onclick={() => theme.setScheme(one.id)}>{one.label}</button
            >
          {/each}
        </div>
      </div>
      <div class="line">
        <span>Accent</span>
        <div class="accents" role="radiogroup" aria-label="Accent">
          {#each ACCENTS as one (one.id)}
            <button
              type="button"
              role="radio"
              class="accent"
              class:on={theme.accent === one.id}
              aria-checked={theme.accent === one.id}
              aria-label={one.name}
              style:--swatch={accentColour(one.id, theme.current)}
              onclick={() => theme.setAccent(one.id)}
            ></button>
          {/each}
        </div>
      </div>
    </div>
    {@render children?.()}
    <div class="card">
      {@render after?.()}
      {#if account.user}
        <button type="button" class="orden-row is-danger" data-phone-leave onclick={leave}>Log out</button>
      {/if}
    </div>
  </div>
</div>

<style>
  .page {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-2) var(--space-4) var(--space-6);
  }
  .body :global(.orden-section) {
    margin: var(--space-5) var(--space-1) var(--space-2);
  }
  .body :global(.card) {
    display: flex;
    flex-direction: column;
    border-radius: var(--card-radius);
    background: var(--surface);
    overflow: hidden;
  }
  .body :global(.card + .card) {
    margin-top: var(--space-5);
  }
  .body :global(.card > :not(:first-child)) {
    box-shadow: inset 0 1px var(--line);
  }
  .who {
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-5) var(--space-4);
    text-align: center;
  }
  .who :global(*) {
    box-shadow: none;
  }
  .name {
    margin-top: var(--space-2);
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .mail {
    color: var(--muted);
    font-size: var(--text-base);
    overflow-wrap: anywhere;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch-row);
    padding: var(--space-2) var(--touch-pad);
    color: var(--text);
    font-size: var(--text-row);
  }
  .accents {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .accent {
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    display: grid;
    place-items: center;
    -webkit-tap-highlight-color: transparent;
  }
  .accent::before {
    content: '';
    width: var(--space-5);
    height: var(--space-5);
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: 0 0 0 2px var(--surface);
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  .accent.on::before {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--swatch);
  }
</style>
