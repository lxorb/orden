<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { share as shareStore } from '../../sharing/src/api'
  import type { GivenRole } from '../../accounts/src/api'
  import { Copied, Select } from '../../ui-controls/src/api'
  import { ROLES } from './roles'

  const { store, button }: { store: typeof shareStore; button: Snippet<[copy: () => void, label: string]> } = $props()
  const link = $derived(store.who?.link ?? null)
  const anyone = $derived(link?.mode === 'open')
  const said = new Copied()
  $effect(() => () => said.stop())
  const ACCESS = [
    { value: 'approval', label: 'Only people invited' },
    { value: 'open', label: 'Anyone with the link' },
  ]
  async function copy() {
    const url = await store.linkUrl()
    if (url) await said.copy(url, true)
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
{@render button(() => void copy(), said.what ? 'Link copied' : 'Copy link')}

<style>
  .pick {
    display: flex;
    min-width: 0;
  }
</style>
