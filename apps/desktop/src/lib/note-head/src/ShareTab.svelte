<script lang="ts">
  import CloudOff from 'lucide/dist/esm/icons/cloud-off.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Link from 'lucide/dist/esm/icons/link.mjs'
  import Lock from 'lucide/dist/esm/icons/lock.mjs'
  import UserRound from 'lucide/dist/esm/icons/user-round.mjs'
  import { settingsWindow, workspaceView } from '@orden/contracts'
  import { account, type GivenRole, type MemberRole } from '../../accounts/src/api'
  import { MemberRows, ROLES } from '../../accounts-ui/src/api'
  import { spaceHolding } from '../../platform/src/api'
  import { canShareItem, share, syncedIds } from '../../sharing/src/api'
  import { copyText, Select } from '../../ui-controls/src/api'
  import Icon from './Icon.svelte'

  const { path }: { path: string } = $props()
  const space = $derived(spaceHolding(workspaceView().spaces, path))
  const synced = $derived(syncedIds(path) !== null)
  const may = $derived(canShareItem(path))
  const link = $derived(share.who?.link ?? null)
  const anyone = $derived(link?.mode === 'open')
  let copied = $state(false)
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
    await copyText(url)
    copied = true
    setTimeout(() => (copied = false), 1600)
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
  {#if may}
    <p class="label">General access</p>
    <div class="access">
      <span class="orden-badge" class:is-open={anyone}><Icon icon={anyone ? Globe : Lock} size="md" /></span>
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
      <button class="copy" type="button" onclick={() => void copy()} disabled={share.busy}>
        <Icon icon={Link} />{copied ? 'Copied' : 'Copy link'}
      </button>
    </div>
  {/if}
{/if}

<style>
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-3) var(--space-2);
  }
  .empty .orden-badge {
    width: 40px;
    height: 40px;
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
  .access .orden-badge.is-open {
    --badge-fill: var(--accent-soft);
    --badge-ink: var(--accent);
  }
  .pick {
    flex: 1;
    min-width: 0;
    display: flex;
  }
  .copy {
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
    .copy:hover:not(:disabled) {
      border-color: var(--accent);
      color: var(--accent);
    }
  }
</style>
