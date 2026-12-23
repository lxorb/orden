<script lang="ts">
  import { account } from '../../accounts/src/api'
  import { EditRow, EditSheet } from '../../ui-controls/src/api'

  const { label = 'Display name' }: { label?: string } = $props()
  const name = $derived(account.user ? (account.user.name ?? null) : (account.guest?.name ?? null))
  let editing = $state(false)
  let typed = $state('')
  function edit() {
    typed = name ?? ''
    editing = true
  }
</script>

<EditRow {label} value={name} hint="The name the others see on what you share and in chats." onedit={edit} />
<EditSheet
  open={editing}
  title={label}
  ready={!!typed.trim() && typed.trim() !== name}
  onsave={() => account.rename(typed.trim())}
  onclose={() => (editing = false)}
>
  <label
    >{label}<input
      class="orden-field"
      bind:value={typed}
      placeholder="Your name"
      spellcheck="false"
      data-lands
    /></label
  >
</EditSheet>
