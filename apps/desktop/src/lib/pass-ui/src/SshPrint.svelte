<script lang="ts">
  import type { SshKey } from '@orden/pass/types'
  import { sshFingerprint, sshPublicOf } from '@orden/pass/ssh'
  import { loadedFor } from '../../platform/src/api'
  import FieldRow from './FieldRow.svelte'

  const { content }: { content: SshKey } = $props()
  const print = loadedFor(() => content.publicKey.trim() || (sshPublicOf(content.privateKey) ?? ''), sshFingerprint)
</script>

{#if print.now?.value}
  <section class="pass-card">
    <FieldRow label="Fingerprint" value={print.now.value} mono />
  </section>
{/if}
