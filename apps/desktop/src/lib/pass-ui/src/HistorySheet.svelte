<script lang="ts">
  import type { Item } from '@orden/pass/types'
  import { loadedFor, localDate } from '../../platform/src/api'
  import { message, prompt } from '../../ui-kit/src/api'
  import { Sheet } from '../../ui-controls/src/api'
  import { mayEditItem, pass, type PassUi } from '../../pass-sync/src/api'

  const { ui }: { ui: PassUi } = $props()
  const asked = $derived(ui.asked('history'))
  const read = loadedFor(
    () => asked?.item ?? null,
    (id): Promise<{ versions: Item[]; wrong: string }> =>
      pass.history(id).then(
        (versions) => ({ versions, wrong: '' }),
        (error: unknown) => ({ versions: [], wrong: message(error, 'The history could not be read.') }),
      ),
  )
  const found = $derived(read.now?.value)
  const when = (stamp: number) => localDate(stamp, { dateStyle: 'medium', timeStyle: 'short' })
  async function restored(rev: number) {
    const sheet = asked
    const at = read.now
    if (!sheet || !at) return
    try {
      await pass.restoreVersion(sheet.item, rev)
      ui.shut(sheet)
    } catch (error) {
      at.value = { versions: [], wrong: message(error, 'The item could not be restored.') }
    }
  }
  async function cleared() {
    const at = read.now
    if (!at) return
    const sure = await prompt.confirm({
      until: pass.opened,
      title: 'Clear the history?',
      detail: 'The older versions are deleted for good.',
      confirmLabel: 'Clear history',
      danger: true,
    })
    if (!sure) return
    try {
      await pass.clearHistory(at.of)
      at.value = { versions: [], wrong: '' }
    } catch (error) {
      at.value = { versions: [], wrong: message(error, 'The item could not be saved.') }
    }
  }
</script>

<Sheet open={asked !== null} title="History" onclose={ui.close}>
  {#if !found}
    <p class="quiet">Reading…</p>
  {:else if found.wrong}
    <p class="quiet" role="alert">{found.wrong}</p>
  {:else if found.versions.length === 0}
    <p class="quiet">No older versions</p>
  {:else}
    <div class="versions">
      {#each found.versions as version (version.rev)}
        <div class="orden-setting version">
          <span class="name">
            <span class="title">{version.content.title || 'Untitled'}</span>
            <span class="when">{when(version.modified)}</span>
          </span>
          {#if mayEditItem(version, pass.vaults)}
            <button class="orden-chip" type="button" onclick={() => void restored(version.rev)}>Restore</button>
          {/if}
        </div>
      {/each}
    </div>
    <button class="orden-action is-danger" type="button" onclick={() => void cleared()}>Clear history</button>
  {/if}
</Sheet>

<style>
  .versions {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .version {
    padding: var(--space-2) var(--space-3);
  }
  .version + .version {
    border-top: 1px solid var(--line);
  }
  .title {
    display: block;
    color: var(--text-strong);
  }
  .when {
    display: block;
    margin-top: 2px;
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .quiet {
    margin: 0;
    padding: var(--space-4);
    color: var(--muted);
    font-size: var(--text-sm);
    text-align: center;
  }
</style>
