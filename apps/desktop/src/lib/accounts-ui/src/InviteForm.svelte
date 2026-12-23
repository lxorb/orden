<script lang="ts">
  import type { share as shareStore } from '../../sharing/src/api'
  import type { MemberRole } from '../../accounts/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { ADMIN, ROLES } from './roles'

  const { store }: { store: typeof shareStore } = $props()
</script>

<form
  class="orden-field compose"
  class:bad={store.wrongAddress}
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
  :global(.orden-setting) .compose {
    flex: 1;
  }
  .compose {
    gap: var(--space-1);
    padding: 3px 3px 3px var(--space-3);
  }
  :global([data-device='phone'] .orden-setting) .compose {
    flex-wrap: wrap;
    height: auto;
  }
  :global([data-device='phone'] .orden-setting) .compose input {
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
    padding: 0 10px;
    border-radius: var(--radius-row);
    font-size: var(--text-sm);
  }
</style>
