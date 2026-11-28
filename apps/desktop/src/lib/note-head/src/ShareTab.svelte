<script lang="ts">
  import CloudOff from 'lucide/dist/esm/icons/cloud-off.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Link from 'lucide/dist/esm/icons/link.mjs'
  import Lock from 'lucide/dist/esm/icons/lock.mjs'
  import UserRound from 'lucide/dist/esm/icons/user-round.mjs'
  import { settingsWindow, syncStore, workspaceView } from '@orden/contracts'
  import { account, type GivenRole, type MemberRole } from '../../accounts/src/api'
  import { MemberRows, ROLES } from '../../accounts-ui/src/api'
  import { spaceHolding } from '../../platform/src/api'
  import { canShareItem, share, shareThisFile, syncedIds } from '../../sharing/src/api'
  import { nameOf, shownName } from '../../platform/src/api'
  import { Copied, Select } from '../../ui-controls/src/api'
  import Icon from './Icon.svelte'

  const { path }: { path: string } = $props()
  const space = $derived(spaceHolding(workspaceView().spaces, path))
  const synced = $derived(syncedIds(path) !== null)
  const may = $derived(canShareItem(path))
  const link = $derived(share.who?.link ?? null)
  const subnotes = $derived(share.who?.subnotes ?? 0)
  const inherited = $derived(share.who?.inherited ?? [])
  const ROLE_WORDS: Record<string, string> = { read: 'Can view', write: 'Can edit' }
  function openVia(id: string) {
    const at = syncStore()?.pathOf(id)
    if (at) void shareThisFile(at)
  }
  const anyone = $derived(link?.mode === 'open')
  const said = new Copied()
  $effect(() => () => said.stop())
  $effect(() => {
    const here = space
    if (here && may) void share.lookItem(here, path)
  })
  const ACCESS = [
    { value: 'approval', label: 'Only people invited' },
    { value: 'open', label: 'Anyone with the link' },
  ]
  function access(mode: string) {
    void share.setLink(link?.role ?? 'read', mode === 'open' ? 'open' : 'approval')
  }
  async function copy() {
    const url = await share.linkUrl()
    if (!url) return
    await said.copy(url, true)
  }
</script>

{#if !account.user}
  <div class="empty">
    <span class="orden-badge"><Icon icon={UserRound} size="md" /></span>
    <span class="title">Sign in to share</span>
    <button class="orden-button" type="button" onclick={() => settingsWindow().show('account')}>Sign in</button>
  </div>
{:else if !synced}
  <div class="empty">
    <span class="orden-badge"><Icon icon={CloudOff} size="md" /></span>
    <span class="title">Turn on sync to share</span>
    <button class="orden-button" type="button" onclick={() => settingsWindow().show('sync', space?.root ?? null)}>
      Sync this space
    </button>
  </div>
{:else}
  {#if share.error}
    <p class="wrong">{share.error}</p>
  {/if}
  {#if may}
    <form
      class="orden-field compose"
      class:bad={share.wrongAddress}
      onsubmit={(event) => {
        event.preventDefault()
        void share.invite()
      }}
    >
      <input
        bind:value={share.email}
        oninput={() => (share.wrongAddress = false)}
        type="text"
        inputmode="email"
        placeholder="Add people by email"
        aria-label="Add people by email"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
      />
      <Select
        value={share.role === 'admin' ? 'write' : share.role}
        options={ROLES}
        onchange={(role: string) => (share.role = role as MemberRole)}
        label="Role"
        plain
      />
      {#if share.email.trim()}
        <button type="submit" class="invite" disabled={share.busy}>Invite</button>
      {/if}
    </form>
  {/if}
  <MemberRows store={share} manages={may} />
  {#each inherited as one (one.via.id)}
    <div class="via">
      <button class="via-head" type="button" onclick={() => openVia(one.via.id)}>
        via {shownName(nameOf(one.via.path))}
      </button>
      {#each one.members as person (person.email ?? person.guest ?? person.name)}
        <div class="via-person">
          <span class="via-name">{person.name ?? person.email ?? ''}</span>
          <span class="via-role">{ROLE_WORDS[person.role] ?? ''}</span>
        </div>
      {/each}
      {#if one.link?.mode === 'open'}
        <div class="via-person">
          <span class="via-name">Anyone with the link</span>
          <span class="via-role">{ROLE_WORDS[one.link.role] ?? ''}</span>
        </div>
      {/if}
    </div>
  {/each}
  {#if may}
    <p class="label">General access</p>
    <div class="access">
      <span class="orden-badge" class:is-on={anyone}><Icon icon={anyone ? Globe : Lock} size="md" /></span>
      <div class="pick">
        <Select
          value={anyone ? 'open' : 'approval'}
          options={ACCESS}
          onchange={access}
          label="General access"
          plain
          disabled={share.busy}
        />
      </div>
      {#if anyone && link}
        <Select
          value={link.role}
          options={ROLES}
          onchange={(role: string) => void share.setLink(role as GivenRole, 'open')}
          label="Role"
          plain
          disabled={share.busy}
        />
      {/if}
      <button class="share-link" type="button" onclick={() => void copy()} disabled={share.busy}>
        <Icon icon={Link} />{said.what ? 'Link copied' : 'Copy link'}
      </button>
    </div>
    {#if subnotes > 0}
      <p class="subnotes">Includes {subnotes} {subnotes === 1 ? 'subnote' : 'subnotes'}</p>
    {/if}
  {/if}
{/if}

<style>
  .via {
    display: flex;
    flex-direction: column;
    margin-top: var(--space-2);
  }
  .via-head {
    align-self: flex-start;
    padding: 2px 0;
    border: none;
    background: none;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    cursor: default;
  }
  @media (hover: hover) {
    .via-head:hover {
      color: var(--accent);
    }
  }
  .via-person {
    display: flex;
    align-items: center;
    min-height: 32px;
    gap: var(--space-2);
    font-size: var(--text-row);
  }
  .via-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-strong);
  }
  .via-role,
  .subnotes {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .subnotes {
    margin: var(--space-1) 0 0;
    font-size: var(--text-xs);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-3) var(--space-2);
  }
  .title {
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .wrong {
    margin: 0 0 var(--space-2);
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .compose {
    padding: 3px 3px 3px var(--space-3);
    gap: var(--space-1);
  }
  .compose.bad {
    border-color: var(--danger);
  }
  .invite {
    flex: none;
    height: 26px;
    padding: 0 10px;
    border: none;
    border-radius: var(--radius-row);
    background: var(--accent);
    color: var(--accent-ink);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: default;
  }
  .label {
    margin: var(--space-3) 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
  }
  .access {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 40px;
  }
  .pick {
    flex: 1;
    min-width: 0;
    display: flex;
  }
  .share-link {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: default;
  }
  @media (hover: hover) {
    .share-link:hover:not(:disabled) {
      border-color: var(--accent);
      color: var(--accent);
    }
  }
</style>
