<script lang="ts">
  import FolderMark from 'lucide/dist/esm/icons/folder.mjs'
  import { Sheet } from '../../ui-controls/src/api'
  import Glyph from './Glyph.svelte'
  import { foldersInOrder, mayEdit, orSaid, pass, type PassUi } from '../../pass-sync/src/api'
  import VaultMark from './VaultMark.svelte'

  const { ui }: { ui: PassUi } = $props()
  const asked = $derived(ui.sheet?.kind === 'move' ? ui.sheet : null)
  const close = () => (ui.sheet = null)
  function moved(vault: string, folder: string | null) {
    if (!asked) return
    const { ids } = asked
    close()
    orSaid(pass.move(ids, vault, folder).then(() => (ui.picked = null)))
  }
</script>

<Sheet
  open={asked !== null}
  title={(asked?.ids.length ?? 0) === 1 ? 'Move 1 item' : `Move ${asked?.ids.length ?? 0} items`}
  onclose={close}
>
  <div class="targets">
    {#each pass.vaults.filter(mayEdit) as vault (vault.id)}
      <button class="orden-row vault" type="button" onclick={() => moved(vault.id, null)}>
        <VaultMark color={vault.color} icon={vault.icon} mark={vault.mark} />
        <span class="orden-row-label">{vault.name}</span>
      </button>
      {#each foldersInOrder(vault.folders) as folder (folder.id)}
        <button
          class="orden-row"
          type="button"
          style:padding-inline-start="calc(var(--row-pad) + {folder.depth + 1} * var(--row-indent))"
          onclick={() => moved(vault.id, folder.id)}
        >
          <Glyph icon={FolderMark} class="orden-row-mark" />
          <span class="orden-row-label">{folder.name}</span>
        </button>
      {/each}
    {/each}
  </div>
</Sheet>

<style>
  .targets {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .vault {
    --row-height-sm: 22px;
  }
</style>
