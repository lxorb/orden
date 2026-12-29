<script lang="ts">
  import { quietly } from '../../platform/src/api'
  import { onMount, type Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import { account, ownFace } from '../../accounts/src/api'
  import { Avatar } from '../../faces/src/api'
  import { statusChoice } from '../../status-choice/src/api'
  import { accentColour, ACCENTS, type SchemeChoice, theme } from '../../theme/src/api'
  import { loadLicences, Segmented } from '../../ui-controls/src/api'
  import { Unloaded, wayBack } from '../../ui-kit/src/api'
  import { leaveAsked } from './leave'
  import NextRow from './NextRow.svelte'
  import PhonePage from './PhonePage.svelte'

  const {
    children,
    after,
    onrefresh,
    ...rest
  }: {
    children?: Snippet
    after?: Snippet
    onrefresh?: () => Promise<unknown>
  } & HTMLAttributes<HTMLDivElement> = $props()
  const back = wayBack()
  let syncing = $state(false)
  let licences = $state<boolean | null>(null)
  function sync() {
    syncing = true
    void onrefresh?.()
      .catch(quietly)
      .then(() => (syncing = false))
  }
  const SCHEMES = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ] as const
  onMount(() => account.listOnce())
</script>

<PhonePage {...rest} data-phone-you-page title="Settings" name="you">
  <section class="card who" aria-label="Account">
    <Avatar face={ownFace()} size={80} />
    <span class="name">{account.known || account.unreached ? (account.name ?? 'Account') : 'Not signed in'}</span>
    {#if account.known?.email}<span class="mail">{account.known.email}</span>{/if}
    {#if account.unreached && !account.restoring}<span class="mail" role="status">Offline</span>{/if}
  </section>
  {#if account.user && account.statusShown}
    <h2 class="orden-section">Status</h2>
    <div class="card" data-phone-status>
      {#await statusChoice() then { default: StatusChoice }}
        <StatusChoice />
      {:catch}
        <Unloaded />
      {/await}
    </div>
  {/if}
  <h2 class="orden-section">Appearance</h2>
  <div class="card">
    <div class="line">
      <span>Mode</span>
      <Segmented
        label="Mode"
        options={SCHEMES}
        value={theme.scheme}
        onpick={(scheme: SchemeChoice) => theme.setScheme(scheme)}
      />
    </div>
    <div class="line">
      <span>Accent</span>
      <div class="accents" role="radiogroup" aria-label="Accent">
        {#each ACCENTS as one (one.id)}
          <button
            type="button"
            role="radio"
            class="orden-dot accent"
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
  {#if !!account.user || !!after || !!onrefresh}
    <div class="card">
      {@render after?.()}
      {#if onrefresh}
        <button type="button" class="orden-row" disabled={syncing} data-phone-sync onclick={sync}
          >{syncing ? 'Syncing' : 'Sync now'}</button
        >
      {/if}
      {#if account.user}
        <button type="button" class="orden-row is-danger" data-phone-leave onclick={() => void leaveAsked(back)}
          >Log out</button
        >
      {/if}
    </div>
  {/if}
  <div class="card">
    <NextRow label="Open source licences" onclick={() => (licences = true)} />
  </div>
  {#if licences !== null}
    {#await loadLicences() then { default: Licences }}
      <Licences open={licences} onclose={() => (licences = false)} />
    {:catch}
      <Unloaded />
    {/await}
  {/if}
</PhonePage>

<style>
  .who {
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-5) var(--space-4);
    text-align: center;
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
