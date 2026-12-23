<script lang="ts">
  import { type Vault, VAULT_COLORS } from '@orden/pass/types'
  import { untrack } from 'svelte'
  import { iconChoice } from '../../icon-picker/src/api'
  import { Sheet } from '../../ui-controls/src/api'
  import { theme } from '../../theme/src/api'
  import { vaultColour, pass, colorName, mergedFields, type PassUi } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import VaultMark from './VaultMark.svelte'

  const { ui }: { ui: PassUi } = $props()
  const asked = $derived(ui.sheet?.kind === 'vault' ? ui.sheet : null)
  const editing = $derived(asked?.vault ? (pass.vaults.find((one) => one.id === asked.vault) ?? null) : null)
  const lookOf = (vault: Vault | null) => ({
    name: vault?.name ?? '',
    description: vault?.description ?? '',
    color: vault?.color ?? 'purple',
    icon: vault?.icon ?? 'home',
    mark: vault?.mark,
  })
  let was = lookOf(null)
  let form = $state(lookOf(null))
  const doing = new Doing()
  $effect(() => {
    if (!asked) return
    was = untrack(() => lookOf(editing))
    form = { ...was }
    doing.wrong = ''
  })
  const close = () => (ui.sheet = null)
  function kept(event: SubmitEvent) {
    event.preventDefault()
    const look = { ...form, name: form.name.trim() }
    if (!look.name) return
    const sheet = asked
    void doing.run(async () => {
      if (editing) {
        const merged = mergedFields(was, look, lookOf(editing))
        await pass.updateVault(editing.id, { ...merged, mark: merged.mark })
        ui.shut(sheet)
      } else {
        const made = await pass.createVault(look)
        ui.shut(sheet)
        await ui.choose({ kind: 'vault', vault: made.id, folder: null })
      }
    }, 'The vault could not be kept.')
  }
</script>

<Sheet open={asked !== null} title={editing ? 'Edit vault' : 'New vault'} onclose={close}>
  {#snippet mark()}<VaultMark color={form.color} icon={form.icon} mark={form.mark} />{/snippet}
  <form class="vault-form" onsubmit={kept}>
    <input class="orden-field is-value" placeholder="Name" aria-label="Name" bind:value={form.name} data-lands />
    <input
      class="orden-field is-value"
      placeholder="Description"
      aria-label="Description"
      bind:value={form.description}
    />
    <div class="orden-section">Colour</div>
    <div class="dots" role="radiogroup" aria-label="Colour">
      {#each VAULT_COLORS as one (one)}
        <button
          type="button"
          class="dot"
          class:on={form.color === one}
          role="radio"
          aria-checked={form.color === one}
          aria-label={colorName(one)}
          title={colorName(one)}
          style:--dot={vaultColour(one, theme.current)}
          onclick={() => (form.color = one)}
        ></button>
      {/each}
    </div>
    <div class="orden-section">Icon</div>
    <button
      type="button"
      class="orden-row chooser"
      onclick={() => iconChoice.pass(form.mark ?? null, (chosen) => (form.mark = chosen ?? undefined))}
    >
      <VaultMark color={form.color} icon={form.icon} mark={form.mark} />
      <span class="orden-row-label">Choose an icon</span>
    </button>
    {#if doing.wrong}<p class="pass-wrong" role="alert">{doing.wrong}</p>{/if}
    <div class="pass-buttons">
      <button class="orden-button is-quiet" type="button" onclick={close}>Cancel</button>
      <button class="orden-button" type="submit" disabled={!form.name.trim() || doing.busy}>
        {editing ? 'Save' : 'Create vault'}
      </button>
    </div>
  </form>
</Sheet>

<style>
  .vault-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 0 var(--space-2) var(--space-2);
  }
  .orden-section {
    margin: var(--space-2) 0 0;
  }
  .dots {
    display: grid;
    grid-template-columns: repeat(10, minmax(0, 32px));
    gap: 2px;
  }
  .dot {
    display: grid;
    place-items: center;
    height: 32px;
    padding: 0;
    border: none;
    background: none;
  }
  .dot::after {
    content: '';
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--dot);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 28%, transparent);
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  .dot.on::after {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent);
  }
  .chooser {
    gap: var(--space-2);
  }
</style>
