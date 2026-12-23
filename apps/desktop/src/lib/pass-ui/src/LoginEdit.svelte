<script lang="ts">
  import type { Login } from '@orden/pass/types'
  import { FIELD_ICONS, pass, type PassUi, totpWrong } from '../../pass-sync/src/api'
  import EditCard from './EditCard.svelte'
  import EditField from './EditField.svelte'
  import PasswordField from './PasswordField.svelte'
  import WebsitesEdit from './WebsitesEdit.svelte'

  /* eslint-disable prefer-const, @typescript-eslint/no-useless-default-assignment -- the content is bindable, and a $props() pattern cannot be split */
  let { ui, content = $bindable(), oninput }: { ui: PassUi; content: Login; oninput: () => void } = $props()
  /* eslint-enable prefer-const, @typescript-eslint/no-useless-default-assignment */
  const withUsername = $derived(pass.settings.showUsernameField || content.username !== '')
</script>

<EditCard>
  <EditField
    label={withUsername ? 'Email' : 'Email or username'}
    icon={FIELD_ICONS.email}
    bind:value={content.email}
    inputmode="email"
    {oninput}
  />
  {#if withUsername}
    <EditField label="Username" icon={FIELD_ICONS.username} bind:value={content.username} {oninput} />
  {/if}
  <PasswordField {ui} label="Password" bind:value={content.password} onchange={oninput} />
  <EditField
    label="2FA secret key (TOTP)"
    icon={FIELD_ICONS.totp}
    bind:value={content.totp}
    kind="hidden"
    mono
    invalid={totpWrong(content.totp)}
    {oninput}
  />
</EditCard>

<EditCard>
  <WebsitesEdit bind:websites={content.websites} {oninput} />
</EditCard>
