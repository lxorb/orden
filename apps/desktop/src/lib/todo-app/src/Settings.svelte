<script lang="ts">
  import { onMount } from 'svelte'
  import { account } from '../../accounts/src/api'
  import { statusChoice } from '../../status-choice/src/api'
  import { method } from '../../platform/src/api'
  import { theme } from '../../theme/src/api'
  import { REMIND_AT } from './phone'
  import type { Reminders } from './phone.svelte'

  const {
    reminders,
    onrefresh,
    onclose,
  }: { reminders: Reminders; onrefresh: () => Promise<unknown>; onclose: () => void } = $props()
  const SCHEMES = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ] as const
  const exact = method('exactAlarms')
  let late = $state(exact ? !exact() : false)
  let syncing = $state(false)
  $effect(() => {
    if (!exact) return
    const seen = () => {
      if (document.visibilityState === 'visible') late = !exact()
    }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  })
  function sync() {
    syncing = true
    void onrefresh()
      .catch(() => undefined)
      .then(() => (syncing = false))
  }
  function leave() {
    onclose()
    void account.leave()
  }
  onMount(() => account.listOnce())
</script>

<div class="settings" data-todo-settings>
  <h2>Settings</h2>
  {#if account.user && account.statusShown}
    <h3>Status</h3>
    {#await statusChoice() then { default: StatusChoice }}
      <StatusChoice />
    {/await}
  {/if}
  <button
    type="button"
    role="switch"
    class="orden-row line"
    aria-checked={reminders.on}
    data-todo-reminders
    onclick={() => reminders.set(!reminders.on)}
  >
    <span class="words">
      <span>Reminders</span>
      <span class="hint">At {REMIND_AT}:00 on the day a todo is due or starts</span>
    </span>
    <span class="knob" class:on={reminders.on} aria-hidden="true"></span>
  </button>
  {#if reminders.on && late}
    <button type="button" class="orden-row" data-todo-exact onclick={() => method('askExactAlarms')?.()}
      >Let reminders ring on time</button
    >
  {/if}
  <div class="schemes" role="radiogroup" aria-label="Appearance">
    {#each SCHEMES as one (one.id)}
      <button
        type="button"
        role="radio"
        class="scheme"
        class:on={theme.scheme === one.id}
        aria-checked={theme.scheme === one.id}
        data-todo-scheme={one.id}
        onclick={() => theme.setScheme(one.id)}>{one.label}</button
      >
    {/each}
  </div>
  <button type="button" class="orden-row" disabled={syncing} data-todo-sync onclick={sync}
    >{syncing ? 'Syncing' : 'Sync now'}</button
  >
  <p class="who">{account.user?.email ?? ''}</p>
  <button type="button" class="orden-row is-danger" data-todo-leave onclick={leave}>Log out</button>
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
  .settings :global(button) {
    min-height: var(--touch-target);
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    height: auto;
    padding-block: var(--space-2);
    text-align: start;
  }
  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .hint {
    color: var(--muted-strong);
    font-size: var(--text-sm);
  }
  .knob {
    position: relative;
    flex: none;
    width: 44px;
    height: 26px;
    border-radius: 13px;
    background: var(--line-strong);
    transition: background var(--dur-fast) var(--ease-out);
  }
  .knob::after {
    content: '';
    position: absolute;
    top: 3px;
    left: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--bg);
    transition: translate var(--dur-fast) var(--ease-out);
  }
  .knob.on {
    background: var(--accent);
  }
  .knob.on::after {
    translate: 18px 0;
  }
  .schemes {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    border-radius: 14px;
    background: var(--bg);
  }
  .scheme {
    flex: 1 1 auto;
    border: none;
    border-radius: 10px;
    background: none;
    color: var(--muted-strong);
    font: inherit;
    font-weight: 600;
  }
  .scheme.on {
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-sm);
  }
  .who {
    margin: var(--space-3) 0 0;
    color: var(--muted-strong);
    overflow-wrap: anywhere;
  }
</style>
