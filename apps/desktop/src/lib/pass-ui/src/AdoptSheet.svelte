<script lang="ts">
  import { Sheet } from '../../ui-controls/src/api'
  import { pass, type PassUi } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'

  const { ui }: { ui: PassUi } = $props()
  const open = $derived(ui.sheet?.kind === 'adopt' && pass.conflict)
  let password = $state('')
  const doing = new Doing()
  $effect(() => {
    if (!open) password = ''
    doing.wrong = ''
  })
  const close = () => (ui.sheet = null)
  function adopted(event: SubmitEvent) {
    event.preventDefault()
    if (password === '') return
    const { sheet } = ui
    void doing.run(async () => {
      if (await pass.adoptAccountPass(password)) ui.shut(sheet)
      else doing.wrong = 'That is not the password of this account’s Pass.'
    }, 'That Pass could not be opened.')
  }
</script>

<Sheet {open} title="This account already has a Pass" onclose={close}>
  <form class="adopt" onsubmit={adopted}>
    <p class="pass-quiet">
      Another device made a Pass for this account first. Enter that Pass’s password to use it here; what is on this
      device moves into a vault of its own.
    </p>
    <input
      class="orden-field is-value"
      type="password"
      autocomplete="current-password"
      placeholder="Pass password"
      aria-label="Pass password"
      bind:value={password}
      data-lands
    />
    {#if doing.wrong}<p class="pass-wrong" role="alert">{doing.wrong}</p>{/if}
    <div class="pass-buttons">
      <button class="orden-button is-quiet" type="button" onclick={close}>Later</button>
      <button class="orden-button" type="submit" disabled={doing.busy || password === ''}>Use that Pass</button>
    </div>
  </form>
</Sheet>

<style>
  .adopt {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 0 var(--space-2) var(--space-2);
  }
</style>
