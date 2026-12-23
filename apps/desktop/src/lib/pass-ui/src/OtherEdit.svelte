<script lang="ts">
  import { type Custom, type SshKey, type Wifi, WIFI_SECURITY } from '@orden/pass/types'
  import { canMakeSshKey, newSshKey, sshPublicOf } from '@orden/pass/ssh'
  import { Select } from '../../ui-controls/src/api'
  import { Doing } from './doing.svelte'
  import EditCard from './EditCard.svelte'
  import EditField from './EditField.svelte'
  import { FIELD_ICONS, securityLabel, type PassUi } from '../../pass-sync/src/api'
  import PasswordField from './PasswordField.svelte'
  import SectionsEdit from './SectionsEdit.svelte'

  /* eslint-disable prefer-const, @typescript-eslint/no-useless-default-assignment -- the content is bindable, and a $props() pattern cannot be split */
  let {
    ui,
    content = $bindable(),
    oninput,
  }: { ui: PassUi; content: Custom | SshKey | Wifi; oninput: () => void } = $props()
  /* eslint-enable prefer-const, @typescript-eslint/no-useless-default-assignment */
  const securities = $derived(WIFI_SECURITY.map((security) => ({ value: security, label: securityLabel(security) })))
  let canGenerate = $state(false)
  const generating = new Doing()
  $effect(() => {
    if (content.kind !== 'ssh') return
    let current = true
    void canMakeSshKey().then((can) => {
      if (current) canGenerate = can
    })
    return () => {
      current = false
    }
  })
  async function generated() {
    if (content.kind !== 'ssh') return
    const made = await newSshKey(content.title.trim().replace(/\s+/g, '-'))
    content.privateKey = made.privateKey
    content.publicKey = made.publicKey
    oninput()
  }
  function filledPublic() {
    if (content.kind !== 'ssh' || content.publicKey.trim() !== '') return
    const derived = sshPublicOf(content.privateKey)
    if (derived) content.publicKey = derived
  }
</script>

{#if content.kind === 'ssh'}
  <EditCard>
    <EditField
      label="Private key"
      icon={FIELD_ICONS.privateKey}
      bind:value={content.privateKey}
      kind="multiline"
      mono
      oninput={() => {
        filledPublic()
        oninput()
      }}
    />
    <EditField
      label="Public key"
      icon={FIELD_ICONS.publicKey}
      bind:value={content.publicKey}
      kind="multiline"
      mono
      {oninput}
    />
  </EditCard>
  {#if canGenerate}
    <button
      class="orden-button is-quiet is-soft generate"
      type="button"
      aria-busy={generating.busy}
      disabled={generating.busy}
      onclick={() => void generating.run(generated, 'A key could not be made here.')}
    >
      {content.privateKey.trim() === '' ? 'Generate key' : 'Generate a new key'}
    </button>
  {/if}
  {#if generating.wrong}<p class="pass-wrong" role="alert">{generating.wrong}</p>{/if}
{:else if content.kind === 'wifi'}
  <EditCard>
    <EditField label="Network name" icon={FIELD_ICONS.network} bind:value={content.ssid} {oninput} />
    <PasswordField {ui} bind:value={content.password} {oninput} />
    <div class="pass-pick is-indented orden-edit-row" style:--pick="min(10rem, 50%)">
      <span class="pass-label">Security</span>
      <Select
        plain
        label="Security"
        value={content.security}
        options={securities}
        onchange={(value: string) => {
          content.security = WIFI_SECURITY.find((one) => one === value) ?? 'wpa2'
          oninput()
        }}
      />
    </div>
  </EditCard>
{/if}

<SectionsEdit bind:sections={content.sections} {oninput} />

<style>
  .generate {
    align-self: flex-start;
  }
</style>
