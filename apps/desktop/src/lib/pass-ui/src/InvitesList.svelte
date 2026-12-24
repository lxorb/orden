<script lang="ts">
  import type { VaultMeta } from '@orden/pass/types'
  import type { Invite } from '@orden/pass/wire'
  import { said } from '../../ui-kit/src/api'
  import { roleName, pass, passSync } from '../../pass-sync/src/api'
  import { arrived } from './arrived'
  import { Doing } from './doing.svelte'
  import VaultMark from './VaultMark.svelte'

  const invites = $derived(passSync.invites)
  let metas = $state.raw<Record<string, VaultMeta | null>>({})
  let codes = $state.raw<Record<string, string | null>>({})
  const doing = new Doing()
  async function perVault<T>(read: (invite: Invite) => Promise<T>): Promise<Record<string, T | null>> {
    const found = invites.map(async (one) => [one.vault, await read(one).catch(() => null)] as const)
    return Object.fromEntries(await Promise.all(found))
  }
  $effect(() =>
    arrived(
      perVault((one) => pass.inviteMeta(one)),
      (found) => (metas = found),
    ),
  )
  $effect(() =>
    arrived(
      perVault((one) => pass.inviterCode(one)),
      (found) => (codes = found),
    ),
  )
  const fromOf = (invite: Invite) => (invite.fromName ? `${invite.fromName} (${invite.from})` : invite.from)
  function answered(invite: Invite, accept: boolean) {
    const name = metas[invite.vault]?.name ?? 'the vault'
    void doing.run(async () => {
      if (accept) await pass.acceptInvite(invite)
      else await pass.declineInvite(invite.vault)
      passSync.invites = passSync.invites.filter((one) => one.vault !== invite.vault)
      said.say(accept ? `You joined ${name}` : 'Invitation declined')
    }, 'The invitation could not be answered.')
  }
</script>

{#if invites.length}
  <section class="invites" aria-label="Invitations">
    <h3 class="orden-section">Invitations</h3>
    {#each invites as invite (invite.vault)}
      {@const meta = metas[invite.vault] ?? null}
      <div class="invite" data-invite={invite.vault}>
        {#if meta}<VaultMark color={meta.color} icon={meta.icon} mark={meta.mark} />{/if}
        <span class="what">
          <span class="name">{meta?.name ?? 'A shared vault'}</span>
          <span class="meta">{fromOf(invite)} invited you: {roleName(invite.role)}</span>
          {#if codes[invite.vault]}
            <span class="meta" data-inviter-code>Their safety code: {codes[invite.vault] ?? ''}</span>
          {/if}
          {#if invite.key === null}
            <span class="meta">Waiting for them to confirm you</span>
          {/if}
        </span>
        <div class="buttons">
          <button
            class="orden-button is-quiet is-soft"
            type="button"
            disabled={doing.busy}
            onclick={() => answered(invite, false)}>Decline</button
          >
          <button
            class="orden-button"
            type="button"
            disabled={doing.busy || invite.key === null}
            onclick={() => answered(invite, true)}>Accept</button
          >
        </div>
      </div>
    {/each}
    {#if doing.wrong}<p class="orden-wrong" role="alert">{doing.wrong}</p>{/if}
  </section>
{/if}

<style>
  .invites {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: 0 var(--space-2) var(--space-2);
    border-bottom: 1px solid var(--line);
  }
  .orden-section {
    margin: var(--space-2) 0 0;
    padding: 0 var(--space-2);
  }
  .invite {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .what {
    flex: 1;
    min-width: 10rem;
    display: flex;
    flex-direction: column;
  }
  .name {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .meta {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .buttons {
    display: flex;
    gap: var(--space-1);
    margin-inline-start: auto;
  }
</style>
