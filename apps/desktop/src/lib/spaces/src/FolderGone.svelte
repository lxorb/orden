<script lang="ts">
  import { type Space, spaceFolder, workspace } from '../../workspace/src/api'

  const { space }: { space: Space } = $props()
  let busy = $state(false)
  async function does(what: 'chooseFolder' | 'removeSpace') {
    const one = space
    busy = true
    await (await spaceFolder())[what](workspace, one).finally(() => (busy = false))
  }
</script>

<div class="orden-nothing orden-quiet" data-folder-gone>
  <p>Folder not found</p>
  <button class="orden-chip" disabled={busy} onclick={() => does('chooseFolder')}>Choose folder</button>
  <button class="orden-chip" disabled={busy} onclick={() => does('removeSpace')}>Remove space</button>
</div>
