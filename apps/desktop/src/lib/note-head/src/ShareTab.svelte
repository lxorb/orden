<script lang="ts">
  import { untrack } from 'svelte'
  import CloudOff from 'lucide/dist/esm/icons/cloud-off.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Link from 'lucide/dist/esm/icons/link.mjs'
  import Lock from 'lucide/dist/esm/icons/lock.mjs'
  import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs'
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
  const root = $derived(space?.root ?? null)
  const starting = $derived(space !== null && account.syncable && !(syncStore()?.engineReady ?? true))
  const remote = $derived(starting || root === null ? null : (syncStore()?.remoteIdFor(root) ?? null))
  const synced = $derived(!starting && syncedIds(path) !== null)
  const may = $derived(!starting && canShareItem(path))
  let looked = $state(false)
  const who = $derived(looked ? share.who : null)
  const link = $derived(who?.link ?? null)
  const subnotes = $derived(who?.subnotes ?? 0)
  const inherited = $derived(who?.inherited ?? [])
  const ROLE_WORDS: Record<string, string> = { read: 'Can view', write: 'Can edit' }
  function openVia(id: string) {
    const at = syncStore()?.pathOf(id)
    if (at) void shareThisFile(at)
  }
  const anyone = $derived(link?.mode === 'open')
  const said = new Copied()
  $effect(() => () => said.stop())
  function lookAt(note: string) {
    const here = spaceHolding(workspaceView().spaces, note)
    if (here) void share.lookItem(here, note)
  }
  $effect(() => {
    const note = path
    if (root === null || !may) return
    untrack(() => {
      lookAt(note)
      looked = true
    })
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

{#if account.unreached}
  <div class="empty" role="status">
    <span class="orden-badge"><Icon icon={CloudOff} size="md" /></span>
    <span class="title">Offline</span>
  </div>
{:else if !account.user}
  <div class="empty">
    <span class="orden-badge"><Icon icon={UserRound} size="md" /></span>
    <span class="title">Sign in to share</span>
    <button class="orden-button" type="button" onclick={() => settingsWindow().show('account')}>Sign in</button>
  </div>
{:else if starting}
  <div class="empty" role="status">
    <span class="orden-badge"><Icon icon={RefreshCw} size="md" /></span>
    <span class="title">Checking sync</span>
  </div>
{:else if space === null || remote === null}
  <div class="empty">
    <span class="orden-badge"><Icon icon={CloudOff} size="md" /></span>
    <span class="title">Turn on sync to share</span>
    <button class="orden-button" type="button" onclick={() => settingsWindow().show('sync', root)}>
      Sync this space
    </button>
  </div>
{:else if !synced}
  <div class="empty" role="status">
    <span class="orden-badge"><Icon icon={RefreshCw} size="md" /></span>
    <span class="title">This note has not synced yet</span>
    <span class="said">You can share it once it has.</span>
  </div>
{:else if !may}
  <div class="empty" role="status">
    <span class="orden-badge"><Icon icon={Lock} size="md" /></span>
    <span class="title">Only the owner and admins can share</span>
    <span class="said">Ask them to share this note.</span>
  </div>
{:else if looked}
  {#if share.error}
    <p class="wrong">
      {share.error}
      {#if !share.who}
        <button class="again" type="button" onclick={() => lookAt(path)} disabled={share.busy}>Try again</button>
      {/if}
    </p>
  {/if}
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
  <MemberRows store={share} manages />
  {#each inherited as one (one.via.id)}
    <div class="via">
      <button class="via-head" type="button" onclick={() => openVia(one.via.id)}>
        via {shownName(nameOf(one.via.path))}
      </button>
      {#each one.members as person, at (at)}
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
  .said {
    margin-top: calc(-1 * var(--space-2));
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .title {
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .again {
    margin-inline-start: var(--space-1);
    padding: 0;
    border: none;
    background: none;
    color: var(--accent);
    font: inherit;
    font-weight: var(--weight-strong);
    cursor: default;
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
  :global([data-touch]) .access {
    flex-wrap: wrap;
  }
  :global([data-touch]) .share-link {
    flex: 1 0 100%;
    justify-content: center;
    height: var(--touch-target);
  }
  @media (hover: hover) {
    .share-link:hover:not(:disabled) {
      border-color: var(--accent);
      color: var(--accent);
    }
  }
</style>
