<script lang="ts">
  import { Sheet } from '../../ui-controls/src/api'
  import { pass, type PassUi } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import { secret } from './secret'

  const { ui }: { ui: PassUi } = $props()
  const open = $derived(ui.sheet?.kind === 'adopt' && pass.conflict)
  let password = $state('')
  const doing = new Doing()
  $effect(() => {
    if (!open) password = ''
    doing.wrong = ''
  })
  function adopted(event: SubmitEvent) {
    event.preventDefault()
    if (password === '') return
    const on = ui
    const { sheet } = on
    void doing.run(async () => {
      if (await pass.adoptAccountPass(password)) on.shut(sheet)
      else doing.wrong = 'That is not the password of this account’s Pass.'
    }, 'That Pass could not be opened.')
  }
</script>

<Sheet source="pass" {open} title="This account already has a Pass" onclose={ui.close}>
  <form class="pass-form is-sheet" onsubmit={adopted}>
    <p class="orden-quiet">
      Another device made a Pass for this account first. Enter that Pass’s password to use it here; what is on this
      device moves into a vault of its own.
    </p>
    <input
      class="orden-field is-value"
      {...secret('Pass password', 'current-password')}
      bind:value={password}
      data-lands
    />
    {#if doing.wrong}<p class="orden-wrong" role="alert">{doing.wrong}</p>{/if}
    <div class="orden-acts">
      <button class="orden-button is-quiet" type="button" onclick={ui.close}>Later</button>
      <button class="orden-button" type="submit" disabled={doing.busy || password === ''}>Use that Pass</button>
    </div>
  </form>
</Sheet>
