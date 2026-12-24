<script lang="ts">
  import { Facts } from '../../ui-controls/src/api'
  import { prompt } from '../../ui-kit/src/api'
  import type { Item, Login } from '@orden/pass/types'
  import KeyRound from 'lucide/dist/esm/icons/key-round.mjs'
  import X from 'lucide/dist/esm/icons/x.mjs'
  import { localDate } from '../../platform/src/api'
  import Glyph from './Glyph.svelte'
  import { mayEditItem, orSaid, pass } from '../../pass-sync/src/api'

  const { item, content }: { item: Item; content: Login } = $props()
  const editable = $derived(item.trashed === null && mayEditItem(item, pass.vaults))
  async function remove(id: string, site: string) {
    const sure = await prompt.confirm({
      until: pass.opened,
      title: `Remove the passkey for ${site}?`,
      detail: 'You will no longer be able to sign in with it.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!sure) return
    orSaid(
      pass.update(item.id, (now) =>
        now.kind === 'login' ? { ...now, passkeys: now.passkeys.filter((one) => one.id !== id) } : now,
      ),
    )
  }
</script>

{#if content.passkeys.length}
  <section class="pass-card" aria-label="Passkeys">
    <h3 class="orden-section">Passkeys</h3>
    {#each content.passkeys as key (key.id)}
      <div class="line" data-passkey={key.rpId}>
        <Glyph icon={KeyRound} />
        <span class="words">
          <span class="user">{key.userName || key.userDisplayName || 'Passkey'}</span>
          <span class="meta"
            ><Facts
              parts={[key.rpName || key.rpId, key.created ? localDate(key.created, { dateStyle: 'medium' }) : '']}
            /></span
          >
        </span>
        {#if editable}
          <button
            class="orden-glyph"
            type="button"
            aria-label="Remove the passkey for {key.rpId}"
            title="Remove"
            onclick={() => void remove(key.id, key.rpName || key.rpId)}
          >
            <Glyph icon={X} />
          </button>
        {/if}
      </div>
    {/each}
  </section>
{/if}

<style>
  .pass-card > .orden-section {
    margin: 0;
    padding: var(--space-3) var(--space-3) var(--space-1);
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--row-height);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
  }
  .line + .line {
    border-top: 1px solid var(--line);
  }
  .words {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .user {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-row);
    color: var(--text);
  }
  .meta {
    font-size: var(--text-sm);
    color: var(--muted);
  }
</style>
