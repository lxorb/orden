<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { dur, fly } from '../../platform/src/api'
  import { layer } from '../../ui-kit/src/api'
  import { plainOrigin } from '@orden/scan/web-address'
  import { asked, type DialogAsked, type PermissionAsked } from './asked.svelte'
  import { ASK_NAMES } from './permissions.svelte'

  const { tab, focused }: { tab: string; focused: boolean } = $props()
  const dialog = $derived(asked.dialogOf(tab))
  const permission = $derived(dialog ? null : asked.permissionOf(tab))
  $effect(() => layer('outside', focused && (dialog ?? permission) !== null, refuse, undefined, null))
  function refuse() {
    if (dialog) asked.answerDialog(dialog, false)
    else if (permission) asked.answerPermission(permission, false, false)
  }
  let typed = $derived(dialog?.default ?? '')
  let user = $derived(dialog?.default ?? '')
  function siteOf(origin: string | null): string {
    return origin ? plainOrigin(origin) : 'This page'
  }
  function asksOf(one: PermissionAsked): string {
    const names = one.asks.map((ask) => ASK_NAMES[ask].toLowerCase())
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}` : (names[0] ?? '')
  }
  function leaving(one: DialogAsked): { title: string; ok: string; no: string } {
    return one.reload
      ? { title: 'Reload this page?', ok: 'Reload', no: 'Stay' }
      : { title: 'Leave this page?', ok: 'Leave', no: 'Stay' }
  }
  function dialogKey(event: KeyboardEvent, one: DialogAsked) {
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    answer(one)
  }
  function answer(one: DialogAsked) {
    asked.answerDialog(one, true, typed, user)
  }
  let ask = $state<HTMLElement | null>(null)
  $effect(() => {
    if (!focused || !(dialog ?? permission)) return
    ask?.querySelector<HTMLElement>('input, .orden-button.is-primary')?.focus()
  })
</script>

{#if dialog}
  {@const one = dialog}
  <div
    class="orden-screen ask"
    role="alertdialog"
    aria-label={siteOf(one.origin)}
    tabindex="-1"
    bind:this={ask}
    onkeydown={(event) => dialogKey(event, one)}
    transition:fly={{ y: -8, duration: dur(140), easing: cubicOut }}
  >
    {#if one.kind === 'beforeunload'}
      {@const words = leaving(one)}
      <p class="title">{words.title}</p>
      <p class="said">Changes you made may not be saved.</p>
      <div class="rows orden-acts">
        <button class="orden-button is-quiet" onclick={() => asked.answerDialog(one, false)}>{words.no}</button>
        <button class="orden-button is-primary" onclick={() => asked.answerDialog(one, true)}>{words.ok}</button>
      </div>
    {:else if one.kind === 'sign-in'}
      <p class="title">Sign in to {siteOf(one.origin)}</p>
      <input
        class="orden-field"
        bind:value={user}
        aria-label="User name"
        placeholder="User name"
        autocomplete="username"
        spellcheck="false"
      />
      <input
        class="orden-field"
        type="password"
        bind:value={typed}
        aria-label="Password"
        placeholder="Password"
        autocomplete="current-password"
      />
      <div class="rows orden-acts">
        <button class="orden-button is-quiet" onclick={() => asked.answerDialog(one, false)}>Cancel</button>
        <button class="orden-button is-primary" onclick={() => answer(one)}>Sign in</button>
      </div>
    {:else}
      <p class="title">{siteOf(one.origin)} says</p>
      {#if one.message}<p class="said">{one.message}</p>{/if}
      {#if one.kind === 'prompt'}
        <input class="orden-field" bind:value={typed} aria-label={one.message || 'Answer'} spellcheck="false" />
      {/if}
      <div class="rows orden-acts">
        {#if one.kind !== 'alert'}
          <button class="orden-button is-quiet" onclick={() => asked.answerDialog(one, false)}>Cancel</button>
        {/if}
        <button class="orden-button is-primary" onclick={() => answer(one)}>OK</button>
      </div>
    {/if}
  </div>
{:else if permission}
  {@const one = permission}
  <div
    class="orden-screen ask"
    role="alertdialog"
    aria-label={siteOf(one.origin)}
    tabindex="-1"
    bind:this={ask}
    transition:fly={{ y: -8, duration: dur(140), easing: cubicOut }}
  >
    <p class="title">{siteOf(one.origin)} wants to use your {asksOf(one)}</p>
    <div class="rows orden-acts">
      <button class="orden-button is-quiet" onclick={() => asked.answerPermission(one, false)}>Block</button>
      <button class="orden-button is-primary" onclick={() => asked.answerPermission(one, true)}>Allow</button>
    </div>
  </div>
{/if}

<style>
  .ask {
    z-index: var(--z-sheet);
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    outline: none;
  }
  .title {
    margin: 0;
    font-weight: var(--weight-strong);
    color: var(--text-strong);
    overflow-wrap: anywhere;
  }
  .said {
    margin: 0;
    max-height: 40vh;
    overflow-y: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text);
  }
</style>
