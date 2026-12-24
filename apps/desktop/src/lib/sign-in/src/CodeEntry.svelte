<script lang="ts">
  import { account } from '../../accounts/src/api'
  import CodeBoxes from './CodeBoxes.svelte'

  const { onaccepted }: { onaccepted: () => void } = $props()
  let checking = $state(false)
  let boxes = $state<{ focus: () => void; clear: () => void }>()
  export function focus() {
    boxes?.focus()
  }
  async function check(code: string) {
    const accepted = onaccepted
    checking = true
    const right = await account.form.verify(code).catch(() => false)
    checking = false
    if (right) {
      accepted()
      return
    }
    boxes?.clear()
    focus()
  }
</script>

<CodeBoxes bind:this={boxes} {checking} onfull={(code: string) => void check(code)} />
