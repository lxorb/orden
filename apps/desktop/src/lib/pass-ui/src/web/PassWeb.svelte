<script lang="ts">
  import KeyRound from 'lucide/dist/esm/icons/key-round.mjs'
  import { onDestroy } from 'svelte'
  import { account } from '../../../accounts/src/api'
  import { menu, prompt, reloading, said, Unloaded } from '../../../ui-kit/src/api'
  import { SidebarFoot } from '../../../sidebar/src/api'
  import { contextMenu, feedbackSheet, promptSheet, signInSheet } from '../../../surfaces/src/api'
  import Gate from '../Gate.svelte'
  import PassTab from '../PassTab.svelte'
  import type { PassUi } from '../../../pass-sync/src/api'
  import { showPassAccount } from './account-menu'
  import { startPassWeb } from './start'

  onDestroy(startPassWeb())
  let looked = $state(false)
  void account.looked.then(() => (looked = true))
  const waiting = $derived(!looked || account.restoring)
  $effect(() => {
    if (menu.open) void contextMenu.ask(() => menu.hide())
    if (prompt.open) void promptSheet.ask(() => prompt.dismiss())
    if (account.form.open || account.form.staying) void signInSheet.ask(() => account.form.close())
  })
  $effect(() => {
    if (!waiting && !account.user && !account.unreached) account.form.open = true
  })
</script>

{#snippet corner(ui: PassUi)}
  <SidebarFoot
    scratch={false}
    onwho={(event: MouseEvent) => showPassAccount(event, ui)}
    onsettings={() => void ui.goTo('settings')}
  />
{/snippet}

<main class="pass-web" data-region="pass-web">
  {#if waiting}
    <div class="blank"></div>
  {:else if account.user}
    {#key account.user.id}
      <PassTab tab={null} focused {corner} />
    {/key}
  {:else if account.unreached}
    <Gate icon={KeyRound} title="Orden Pass" line="Offline" />
  {:else}
    <Gate icon={KeyRound} title="Orden Pass">
      <button class="orden-button" type="button" onclick={() => (account.form.open = true)}> Sign in </button>
    </Gate>
  {/if}
</main>

{#if reloading.shown}
  <div class="reload"><Unloaded card /></div>
{/if}

<p class="orden-said" role="status" aria-live="polite">{said.words}</p>

{#if signInSheet.asked}
  {#await signInSheet.asked then SignIn}
    <SignIn />
  {/await}
{/if}
{#if feedbackSheet.asked}
  {#await feedbackSheet.asked then FeedbackSheet}
    <FeedbackSheet />
  {/await}
{/if}
{#if promptSheet.asked}
  {#await promptSheet.asked then PromptSheet}
    <PromptSheet />
  {/await}
{/if}
{#if contextMenu.asked}
  {#await contextMenu.asked then ContextMenu}
    <ContextMenu />
  {/await}
{/if}

<style>
  .pass-web {
    height: calc(100dvh - var(--keyboard));
    padding: var(--inset-top) var(--inset-right) 0 var(--inset-left);
    box-sizing: border-box;
    background: var(--bg);
    color: var(--text);
  }
  .blank {
    height: 100%;
  }
  .reload {
    position: fixed;
    inset-block-end: calc(var(--space-4) + var(--inset-bottom));
    inset-inline: var(--inset-left) var(--inset-right);
    z-index: var(--z-notice);
    display: flex;
    justify-content: center;
    pointer-events: none;
  }
</style>
