<script lang="ts">
  import { OUTSIDE_FOLDER, runCommand } from '@orden/contracts'
  import { forget, isRecord, isString, stored } from '../../platform/src/api'
  import Notice from './Notice.svelte'

  const said = stored(OUTSIDE_FOLDER)
  forget(OUTSIDE_FOLDER)
  const folder = isRecord(said) && isString(said.folder) ? said.folder : ''
  const left = isRecord(said) && Array.isArray(said.left) ? said.left.filter(isString) : []
  const waiting = left.length
    ? ` Not copied yet, so still only in that folder: ${left.join(', ')}. Orden tries again the next time it starts.`
    : ''
  let showing = $state(folder !== '')
</script>

<Notice
  {showing}
  words="Orden no longer opens {folder} in place. Its spaces are kept in Orden now, and the folder is left as it was. To bring in more from it, use Import.{waiting}"
  label="Import"
  run={() => {
    showing = false
    void runCommand('import.show')
  }}
  ongone={() => (showing = false)}
/>
