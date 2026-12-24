<script lang="ts">
  import { untrack } from 'svelte'
  import type { IconNode } from 'lucide'
  import CloudOff from 'lucide/dist/esm/icons/cloud-off.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Link from 'lucide/dist/esm/icons/link.mjs'
  import Lock from 'lucide/dist/esm/icons/lock.mjs'
  import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs'
  import UserRound from 'lucide/dist/esm/icons/user-round.mjs'
  import { settingsWindow, syncStore, workspaceView } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { InviteForm, LinkAccess, MemberRows } from '../../accounts-ui/src/api'
  import { nameOf, shownName, spaceHolding } from '../../platform/src/api'
  import { canShareItem, share, shareThisFile, syncedIds } from '../../sharing/src/api'
  import Icon from './Icon.svelte'

  const { path }: { path: string } = $props()
  const space = $derived(spaceHolding(workspaceView().spaces, path))
  const root = $derived(space?.root ?? null)
  const starting = $derived(space !== null && account.syncable && !(syncStore()?.engineReady ?? true))
  const may = $derived(!starting && canShareItem(path))
  let looked = $state(false)
  const who = $derived(looked ? share.who : null)
  const subnotes = $derived(who?.subnotes ?? 0)
  const anyone = $derived(who?.link?.mode === 'open')
  const ROLE_WORDS: Record<string, string> = { read: 'Can view', write: 'Can edit' }
  function openVia(id: string) {
    const at = syncStore()?.pathOf(id)
    if (at) void shareThisFile(at)
  }
  interface Stop {
    icon: IconNode
    title: string
    said?: string
    act?: { word: string; run: () => void }
  }
  const stop = $derived.by((): Stop | null => {
    if (account.unreached) return { icon: CloudOff, title: 'Offline' }
    if (!account.user) {
      const act = { word: 'Sign in', run: () => settingsWindow().show('account') }
      return { icon: UserRound, title: 'Sign in to share', act }
    }
    if (starting) return { icon: RefreshCw, title: 'Checking sync' }
    if (root === null || !syncStore()?.remoteIdFor(root)) {
      const act = { word: 'Sync this space', run: () => settingsWindow().show('sync', root) }
      return { icon: CloudOff, title: 'Turn on sync to share', act }
    }
    if (!syncedIds(path)) {
      return { icon: RefreshCw, title: 'This note has not synced yet', said: 'You can share it once it has.' }
    }
    if (may) return null
    return { icon: Lock, title: 'Only the owner and admins can share', said: 'Ask them to share this note.' }
  })
  function look() {
    if (space) void share.look(space, path)
    looked = true
  }
  $effect(() => {
    if (may && root !== null && path) untrack(look)
  })
</script>

{#snippet given(name: string, role: string)}
  <div class="via-person">
    <span class="via-name">{name}</span>
    <span class="via-role">{ROLE_WORDS[role] ?? ''}</span>
  </div>
{/snippet}

{#if stop}
  <div class="empty" role={stop.act ? undefined : 'status'}>
    <span class="orden-badge"><Icon icon={stop.icon} size="md" /></span>
    <span class="title">{stop.title}</span>
    {#if stop.said}<span class="said">{stop.said}</span>{/if}
    {#if stop.act}
      <button class="orden-button" type="button" onclick={stop.act.run}>{stop.act.word}</button>
    {/if}
  </div>
{:else if looked}
  {#if share.error}
    <p class="wrong">
      {share.error}
      {#if !share.who}
        <button class="again" type="button" onclick={look} disabled={share.busy}>Try again</button>
      {/if}
    </p>
  {/if}
  <InviteForm store={share} />
  <MemberRows store={share} manages />
  {#each who?.inherited ?? [] as { via, members, link } (via.id)}
    <div class="via">
      <button class="via-head" type="button" onclick={() => openVia(via.id)}>via {shownName(nameOf(via.path))}</button>
      {#each members as person, at (at)}
        {@render given(person.name ?? person.email ?? '', person.role)}
      {/each}
      {#if link?.mode === 'open'}
        {@render given('Anyone with the link', link.role)}
      {/if}
    </div>
  {/each}
  <p class="label">General access</p>
  <div class="access">
    <span class="orden-badge" class:is-on={anyone}><Icon icon={anyone ? Globe : Lock} size="md" /></span>
    <LinkAccess store={share}>
      {#snippet button(copy, label)}
        <button class="share-link" type="button" onclick={copy} disabled={share.busy}>
          <Icon icon={Link} />{label}
        </button>
      {/snippet}
    </LinkAccess>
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
  .said {
    margin-top: calc(-1 * var(--space-2));
    color: var(--muted);
    font-size: var(--text-sm);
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
  .access :global(.pick) {
    flex: 1;
  }
  .share-link {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 var(--space-3);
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
