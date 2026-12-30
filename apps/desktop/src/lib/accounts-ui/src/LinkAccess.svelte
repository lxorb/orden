<script lang="ts">
  import type { share as shareStore } from '../../sharing/src/late'
  import type { GivenRole } from '../../accounts/src/api'
  import { CopyButton, copyText, Select } from '../../ui-controls/src/api'
  import { ROLES } from './roles'

  const { store }: { store: typeof shareStore } = $props()
  const link = $derived(store.who?.link ?? null)
  const anyone = $derived(link?.mode === 'open')
  const ACCESS = [
    { value: 'approval', label: 'Only people invited' },
    { value: 'open', label: 'Anyone with the link' },
  ]
  async function copy() {
    const url = await store.linkUrl()
    return !!url && copyText(url)
  }
</script>

<div class="pick">
  <Select
    value={anyone ? 'open' : 'approval'}
    options={ACCESS}
    onchange={(mode: string) => void store.setLink(link?.role ?? 'read', mode === 'open' ? 'open' : 'approval')}
    label="General access"
    plain
    disabled={store.busy}
  />
</div>
{#if anyone && link}
  <Select
    value={link.role}
    options={ROLES}
    onchange={(role: string) => void store.setLink(role as GivenRole, 'open')}
    label="Role"
    plain
    disabled={store.busy}
  />
{/if}
<div class="link"><CopyButton look="chip" label="Copy link" {copy} disabled={store.busy} /></div>

<style>
  .pick {
    display: flex;
    min-width: 0;
  }
  .link {
    display: grid;
  }
</style>
