<script lang="ts">
  import type { share as shareStore } from '../../sharing/src/api'
  import InviteForm from './InviteForm.svelte'
  import LinkAccess from './LinkAccess.svelte'

  const { store }: { store: typeof shareStore } = $props()
</script>

<div class="orden-setting">
  <InviteForm {store} />
</div>
<div class="orden-setting access">
  <span class="name">General access</span>
  <LinkAccess {store}>
    {#snippet button(copy, label)}
      <button class="share-link orden-chip" type="button" onclick={copy} disabled={store.busy}>{label}</button>
    {/snippet}
  </LinkAccess>
</div>

<style>
  .access {
    gap: var(--space-2);
  }
  .access .name {
    flex: 1;
  }
  .share-link {
    height: 28px;
  }
</style>
