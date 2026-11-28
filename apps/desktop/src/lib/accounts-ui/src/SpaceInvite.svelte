<script lang="ts">
  import type { share as shareStore } from '../../sharing/src/api'
  import type { GivenRole, MemberRole } from '../../accounts/src/api'
  import { Copied, Select } from '../../ui-controls/src/api'
  import { ADMIN, ROLES } from './roles'

  const { store }: { store: typeof shareStore } = $props()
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
    if (!url) return
    await said.copy(url, true)
  }
</script>

<div class="orden-setting invite">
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
      options={[...ROLES, ADMIN]}
      onchange={(role: string) => (store.role = role as MemberRole)}
      label="Role"
      plain
    />
    {#if store.email.trim()}
      <button type="submit" class="send" disabled={store.busy || store.full}>Invite</button>
    {/if}
  </form>
</div>
<div class="orden-setting access">
  <span class="name">General access</span>
  <Select
    value={anyone ? 'open' : 'approval'}
    options={ACCESS}
    onchange={(mode: string) => void store.setLink(link?.role ?? 'read', mode === 'open' ? 'open' : 'approval')}
    label="General access"
    plain
    disabled={store.busy}
  />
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
  <button class="share-link" type="button" onclick={() => void copy()} disabled={store.busy}>
    {said.what ? 'Link copied' : 'Copy link'}
  </button>
</div>

<style>
  .compose {
    flex: 1;
    gap: var(--space-1);
    padding: 3px 3px 3px var(--space-3);
  }
  .compose.bad {
    border-color: var(--danger);
  }
  .send {
    flex: none;
    height: 26px;
    padding: 0 10px;
    border: none;
    border-radius: var(--radius-row);
    background: var(--accent);
    color: var(--accent-ink);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: default;
  }
  .access {
    gap: var(--space-2);
  }
  .access .name {
    flex: 1;
  }
  .share-link {
    flex: none;
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: default;
  }
</style>
