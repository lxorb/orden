<script lang="ts">
  import { FileMark } from '../../../marks/src/api'
  import { loadedFor, nameOf as fileName, relativeTo, withoutExtension } from '../../../platform/src/api'
  import { workspace } from '../../../workspace/src/api'
  import type { Hit } from '../shapes'
  import { firstLine } from './body'
  import { openChat } from './open'
  import { store } from './source.svelte'

  const { path, shown }: { path: string; shown: boolean } = $props()
  let heard = $state(0)
  $effect(() => store().heard(() => heard++))
  const follows = (_value: unknown) => undefined
  const read = loadedFor(
    () => path,
    (of) => {
      const root = workspace.rootHolding(of)
      const names = [withoutExtension(fileName(of))]
      if (root) names.push(withoutExtension(relativeTo(root, of)))
      follows(heard)
      return store().linking(names)
    },
    () => shown,
  )
  const hits = $derived((read.now?.value ?? []).filter((one) => !one.message.deleted))
  function open(hit: Hit) {
    const at = store().entry(hit.chat)?.path
    if (at) openChat(at, {}, hit.message.id)
  }
</script>

{#if hits.length}
  <p class="orden-section">Chats<span>{hits.length}</span></p>
  {#each hits as hit (hit.message.id)}
    <button type="button" class="orden-row" onclick={() => open(hit)}>
      <FileMark mark="chat" path={store().entry(hit.chat)?.path ?? undefined} />
      <span class="orden-row-label">{firstLine(hit.message.body)}</span>
      <span class="where">#{store().entry(hit.chat)?.name ?? ''}</span>
    </button>
  {/each}
{/if}

<style>
  .where {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
