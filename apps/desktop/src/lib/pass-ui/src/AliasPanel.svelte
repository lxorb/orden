<script lang="ts">
  import type { Alias, Item } from '@orden/pass/types'
  import { untrack } from 'svelte'
  import { quietly } from '../../platform/src/api'
  import { aliasStats, type AliasStats, mayEditItem, pass, seenAlias, switchedAlias } from '../../pass-sync/src/api'
  import { arrived } from './arrived'
  import { Doing } from './doing.svelte'
  import SwitchRow from './SwitchRow.svelte'

  const { item, content }: { item: Item; content: Alias } = $props()
  let stats = $state.raw<AliasStats | null>(null)
  const doing = new Doing()
  const editable = $derived(item.trashed === null && mayEditItem(item, pass.vaults))
  $effect(() => {
    const remote = content.remoteId
    stats = null
    if (remote === '' || content.provider === 'manual') return
    return arrived(
      aliasStats(content),
      (found) => (stats = found),
      () => undefined,
    )
  })
  const followed = $derived(editable && content.provider !== 'manual' ? item.id : null)
  $effect(() => {
    const id = followed
    if (id !== null) untrack(() => void seenAlias(id).catch(quietly))
  })
  function switched(on: boolean) {
    void doing.run(() => switchedAlias(item.id, content, on), 'The alias service could not be reached.')
  }
</script>

<section class="pass-card" aria-label="Alias">
  <SwitchRow
    label="Forward mail to this alias"
    on={content.enabled}
    disabled={!editable || doing.busy}
    onchange={switched}
  />
  {#each content.mailboxes as mailbox (mailbox)}
    <div class="pass-line">
      <span class="label orden-quiet">Forwards to</span>
      <span class="orden-one-line">{mailbox}</span>
    </div>
  {/each}
  {#if stats}
    <div class="stats" data-alias-stats>
      <span class="orden-quiet">{stats.days === null ? 'All time' : `Last ${String(stats.days)} days`}</span>
      <span><strong>{stats.forwarded}</strong> forwarded</span>
      <span><strong>{stats.replied}</strong> replied</span>
      <span><strong>{stats.blocked}</strong> blocked</span>
    </div>
  {/if}
  {#if doing.wrong}<p class="wrong orden-wrong" role="alert">{doing.wrong}</p>{/if}
</section>

<style>
  .pass-card > :global(:not(:first-child)) {
    border-top: 1px solid var(--line);
  }
  .label {
    flex: 1;
  }
  .stats {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-sm);
    color: var(--muted-strong);
  }
  .stats strong {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .wrong {
    padding: var(--space-2) var(--space-3);
  }
</style>
