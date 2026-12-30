<script lang="ts">
  import type { share as shareStore } from '../../sharing/src/late'
  import type { MemberRole } from '../../accounts/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { ADMIN, ROLES } from './roles'

  const { store, wraps = false }: { store: typeof shareStore; wraps?: boolean } = $props()
</script>

<form
  class="orden-field compose"
  class:bad={store.wrongAddress}
  class:wraps
  onsubmit={(event) => {
    event.preventDefault()
    void store.invite()
  }}
>
  <input
    bind:value={store.email}
    disabled={store.full}
    oninput={() => (store.wrongAddress = false)}
    type="text"
    inputmode="email"
    placeholder="Add people by email"
    aria-label="Add people by email"
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
  />
  <Select
    value={store.role}
    options={store.item === null ? [...ROLES, ADMIN] : ROLES}
    onchange={(role: string) => (store.role = role as MemberRole)}
    label="Role"
    plain
  />
  {#if store.email.trim()}
    <button type="submit" class="send orden-button" disabled={store.busy || store.full}>Invite</button>
  {/if}
</form>

<style>
  .compose {
    flex: 1;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
  }
  :global([data-device='phone']) .wraps {
    flex-wrap: wrap;
    height: auto;
  }
  :global([data-device='phone']) .wraps input {
    flex: 1 0 100%;
    min-height: var(--touch-target);
  }
  .compose.bad {
    border-color: var(--danger);
  }
  .send {
    flex: none;
    min-height: 0;
    height: 26px;
    padding: 0 var(--space-3);
    border-radius: var(--radius-row);
    font-size: var(--text-sm);
  }
</style>
