<script lang="ts">
  import type { Item } from '@orden/pass/types'
  import Download from 'lucide/dist/esm/icons/download.mjs'
  import Paperclip from 'lucide/dist/esm/icons/paperclip.mjs'
  import X from 'lucide/dist/esm/icons/x.mjs'
  import { message, prompt } from '../../ui-kit/src/api'
  import { readableSize } from '../../accounts/src/api'
  import { mayEditItem, pass, passSync, refusedWord, savedAttachment } from '../../pass-sync/src/api'
  import Glyph from './Glyph.svelte'

  const { item }: { item: Item } = $props()
  let busy = $state<string | null>(null)
  let wrong = $state<string | null>(null)
  const editable = $derived(item.trashed === null && mayEditItem(item, pass.vaults))
  let refused = $state.raw<ReadonlyMap<string, string>>(new Map())
  $effect(() => {
    if (passSync.state === 'syncing') return
    let current = true
    pass.refusedFiles(item.id).then(
      (found) => {
        if (current) refused = found
      },
      (error: unknown) => {
        if (current) wrong = message(error, 'What was not uploaded could not be read.')
      },
    )
    return () => {
      current = false
    }
  })
  async function download(id: string) {
    const attachment = item.attachments.find((one) => one.id === id)
    if (!attachment) return
    busy = id
    wrong = null
    try {
      await savedAttachment(attachment, await pass.fileBytes(item.id, id))
    } catch (error) {
      wrong = message(error, 'The file could not be opened.')
    } finally {
      busy = null
    }
  }
  async function remove(id: string, name: string) {
    const sure = await prompt.confirm({
      until: pass.opened,
      title: `Remove ${name}?`,
      detail: 'The file is deleted from this item.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!sure) return
    wrong = null
    try {
      await pass.detach(item.id, id)
    } catch (error) {
      wrong = message(error, 'The file could not be removed.')
    }
  }
</script>

{#if item.attachments.length}
  <section class="pass-card" aria-label="Attachments">
    <h3 class="orden-section">Attachments</h3>
    {#each item.attachments as file (file.id)}
      <div class="line" data-file={file.name}>
        <Glyph icon={Paperclip} />
        <span class="name">{file.name}</span>
        <span class="meta">{readableSize(file.size)}</span>
        <button
          class="orden-glyph"
          type="button"
          aria-label="Download {file.name}"
          title="Download"
          aria-busy={busy === file.id}
          disabled={busy !== null}
          onclick={() => void download(file.id)}
        >
          <Glyph icon={Download} />
        </button>
        {#if editable}
          <button
            class="orden-glyph"
            type="button"
            aria-label="Remove {file.name}"
            title="Remove"
            onclick={() => void remove(file.id, file.name)}
          >
            <Glyph icon={X} />
          </button>
        {/if}
      </div>
      {@const reason = refused.get(file.id)}
      {#if reason}<p class="wrong pass-wrong" role="alert">{refusedWord(reason)}</p>{/if}
    {/each}
    {#if wrong}<p class="wrong pass-wrong" role="alert">{wrong}</p>{/if}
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
    padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3);
    font-size: var(--text-row);
    color: var(--text);
  }
  .line + .line {
    border-top: 1px solid var(--line);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .wrong {
    padding: var(--space-2) var(--space-3);
  }
</style>
