<script lang="ts">
  import type { Item } from '@orden/pass/types'
  import { loadedFor, localDate } from '../../platform/src/api'
  import { message } from '../../ui-kit/src/api'
  import { Sheet } from '../../ui-controls/src/api'
  import { mayEditItem, pass, type PassUi, sure } from '../../pass-sync/src/api'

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
  const editable = $derived(pass.items.some((one) => one.id === asked?.item && mayEditItem(one, pass.vaults)))
  async function restored(version: Item) {
    const [on, sheet, at] = [ui, asked, read.now]
    if (!sheet || !at) return
    try {
      await pass.restoreVersion(version)
      on.shut(sheet)
    } catch (error) {
      at.value = { versions: [], wrong: message(error, 'The item could not be restored.') }
    }
  }
  async function cleared() {
    const at = read.now
    if (!at) return
    const agreed = await sure({
      title: 'Clear the history?',
      detail: 'The older versions are deleted for good.',
      confirmLabel: 'Clear history',
    })
    if (!agreed) return
    try {
      await pass.clearHistory(at.of)
      at.value = { versions: [], wrong: '' }
    } catch (error) {
      at.value = { versions: [], wrong: message(error, 'The item could not be saved.') }
    }
  }
</script>

<Sheet source="pass" open={asked !== null} title="History" onclose={ui.close}>
  {#if !found}
    <p class="quiet orden-quiet">Reading…</p>
  {:else if found.wrong}
    <p class="quiet orden-quiet" role="alert">{found.wrong}</p>
  {:else if found.versions.length === 0}
    <p class="quiet orden-quiet">No older versions</p>
  {:else}
    <div class="pass-stack">
      {#each found.versions as version (`${version.vault} ${version.rev}`)}
        <div class="orden-setting pass-row is-roomy">
          <span class="name">
            <span class="title">{version.content.title || 'Untitled'}</span>
            <span class="when">{when(version.modified)}</span>
          </span>
          {#if editable}
            <button class="orden-chip" type="button" onclick={() => void restored(version)}>Restore</button>
          {/if}
        </div>
      {/each}
    </div>
    <button class="orden-action is-danger" type="button" onclick={() => void cleared()}>Clear history</button>
  {/if}
</Sheet>

<style>
  .title {
    display: block;
    color: var(--text-strong);
  }
  .when {
    display: block;
    margin-top: var(--space-half);
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .quiet {
    padding: var(--space-4);
    text-align: center;
  }
</style>
