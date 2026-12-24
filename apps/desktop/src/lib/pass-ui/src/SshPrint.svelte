<script lang="ts">
  import type { SshKey } from '@orden/pass/types'
  import { sshFingerprint, sshPublicOf } from '@orden/pass/ssh'
  import { arrived } from './arrived'
  import FieldRow from './FieldRow.svelte'

  const { content }: { content: SshKey } = $props()
  let print = $state<string | null>(null)
  $effect(() => {
    const line = content.publicKey.trim() || (sshPublicOf(content.privateKey) ?? '')
    return arrived(sshFingerprint(line), (found) => (print = found))
  })
</script>

{#if print}
  <section class="pass-card">
    <FieldRow label="Fingerprint" value={print} mono />
  </section>
{/if}
