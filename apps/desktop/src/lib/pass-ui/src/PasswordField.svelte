<script lang="ts">
  import KeyRound from 'lucide/dist/esm/icons/key-round.mjs'
  import EditField from './EditField.svelte'
  import type { PassUi } from '../../pass-sync/src/api'

  /* eslint-disable prefer-const, @typescript-eslint/no-useless-default-assignment -- the content is bindable, and a $props() pattern cannot be split */
  let { ui, value = $bindable(), oninput }: { ui: PassUi; value: string; oninput: () => void } = $props()
  /* eslint-enable prefer-const, @typescript-eslint/no-useless-default-assignment */
  function ongenerate() {
    ui.sheet = {
      kind: 'generator',
      use: (password) => {
        value = password
        oninput()
      },
    }
  }
</script>

<EditField label="Password" icon={KeyRound} kind="hidden" bind:value {oninput} {ongenerate} />
