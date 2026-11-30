<script lang="ts">
  import { type Component, onMount } from 'svelte'
  import { account } from '../../accounts/src/api'
  import { statusChoice } from '../../status-choice/src/api'
  import { theme } from '../../theme/src/api'
  import { segmented } from '../../ui-kit/src/api'

  const {
    quiet,
    Blocked,
    onclose,
  }: {
    quiet: {
      readonly previews: boolean
      readonly sound: boolean
      setPreviews(on: boolean): void
      setSound(on: boolean): void
    }
    Blocked: Component
    onclose: () => void
  } = $props()
  const SCHEMES = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ] as const
  const SWITCHES = [
    {
      id: 'previews',
      label: 'Show message text',
      on: () => quiet.previews,
      set: (on: boolean) => quiet.setPreviews(on),
    },
    { id: 'sound', label: 'Sound', on: () => quiet.sound, set: (on: boolean) => quiet.setSound(on) },
  ]
  function leave() {
    onclose()
    void account.leave()
  }
  onMount(() => account.listOnce())
</script>

<div class="settings" data-chat-settings>
  <h2>Settings</h2>
  {#if account.user && account.statusShown}
    <h3>Status</h3>
    {#await statusChoice() then { default: StatusChoice }}
      <StatusChoice />
    {/await}
  {/if}
  <h3>Notifications</h3>
  {#each SWITCHES as one (one.id)}
    <button
      type="button"
      role="switch"
      class="orden-row line"
      aria-checked={one.on()}
      data-chat-switch={one.id}
      onclick={() => one.set(!one.on())}
    >
      <span>{one.label}</span>
      <span class="orden-switch" class:on={one.on()} aria-hidden="true"></span>
    </button>
  {/each}
  <h3>Blocked people</h3>
  <Blocked />
  <h3>Appearance</h3>
  <div class="orden-segmented" role="radiogroup" aria-label="Appearance" use:segmented>
    {#each SCHEMES as one (one.id)}
      <button
        type="button"
        role="radio"
        class:on={theme.scheme === one.id}
        aria-checked={theme.scheme === one.id}
        data-chat-scheme={one.id}
        onclick={() => theme.setScheme(one.id)}>{one.label}</button
      >
    {/each}
  </div>
  <p class="who">{account.user?.email ?? ''}</p>
  <button type="button" class="orden-row is-danger" data-chat-leave onclick={leave}>Log out</button>
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  h2 {
    margin: 0 0 var(--space-2);
    font-size: 1.125rem;
    font-weight: 650;
  }
  h3 {
    margin: var(--space-3) 0 0;
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }
  .settings > button {
    min-height: var(--touch-target);
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .who {
    margin: var(--space-3) 0 0;
    color: var(--muted-strong);
    overflow-wrap: anywhere;
  }
</style>
