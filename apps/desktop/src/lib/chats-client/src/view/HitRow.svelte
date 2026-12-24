<script lang="ts">
  import type { Who } from '@orden/chats'
  import { Avatar } from '../../../faces/src/api'
  import { faceOf, nameOf } from './people'
  import { store } from './source.svelte'

  const {
    chat,
    author,
    line,
    roomy = false,
    onopen,
  }: { chat: string; author: Who; line: string; roomy?: boolean; onopen: () => void } = $props()
  const entry = $derived(store().list.find((one) => one.id === chat))
  const space = $derived(entry?.space ?? null)
  const who = $derived(nameOf(author, [], space))
</script>

{#if roomy}
  <button type="button" class="orden-row hit" aria-label={`${who}: ${line}`} onclick={onopen}>
    <Avatar face={faceOf(author, [], space)} size={32} />
    <span class="words">
      <span class="top"><strong>{who}</strong><span class="where">{entry?.name ?? ''}</span></span>
      <span class="line">{line}</span>
    </span>
  </button>
{:else}
  <button type="button" class="orden-row" aria-label={`${who}: ${line}`} onclick={onopen}>
    <span class="orden-row-mark"><Avatar face={faceOf(author, [], space)} size={20} /></span>
    <span class="orden-row-label">{line}</span>
    <span class="orden-row-meta">{entry?.name ?? ''}</span>
  </button>
{/if}

<style>
  .hit {
    align-items: flex-start;
    gap: var(--touch-gap);
    padding-block: var(--space-2);
  }
  .words {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }
  strong {
    overflow: hidden;
    color: var(--text-strong);
    font-weight: var(--weight-strong);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .where {
    flex: none;
    max-width: 50%;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-sm);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .line {
    display: -webkit-box;
    overflow: hidden;
    color: var(--text);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow-wrap: anywhere;
  }
</style>
