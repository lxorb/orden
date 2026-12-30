<script lang="ts">
  import { hostOf } from '@orden/pass/urls'
  import X from 'lucide/dist/esm/icons/x.mjs'
  import { Select, Setting, SwitchSetting } from '../../ui-controls/src/api'
  import Act from './Act.svelte'
  import { mayEdit, pausedOn, pauseWord, PAUSES, pass } from '../../pass-sync/src/api'

  const FLAGS = [
    ['autofill', 'Autofill'],
    ['autofillTotp', 'Autofill 2FA codes'],
    ['copyTotpAfterFill', 'Copy 2FA code after autofill'],
    ['suggest', 'Suggest passwords'],
    ['autosave', 'Offer to save logins'],
    ['autoLogin', 'Sign in automatically'],
    ['showUsernameField', 'Show username field'],
  ] as const
  const settings = $derived(pass.settings)
  const sites = $derived(Object.entries(settings.paused).sort(([a], [b]) => a.localeCompare(b)))
  let typed = $state('')
  function unpaused(site: string) {
    pass.setSetting('paused', Object.fromEntries(Object.entries(settings.paused).filter(([one]) => one !== site)))
  }
  function added(event: SubmitEvent) {
    event.preventDefault()
    const site = hostOf(typed.includes('://') ? typed : `https://${typed}`)
    if (!site) return
    pass.setSetting('paused', pausedOn(settings.paused, site))
    typed = ''
  }
</script>

<div class="orden-box">
  {#each FLAGS as [key, label] (key)}
    <SwitchSetting {label} on={settings[key]} onchange={(on: boolean) => pass.setSetting(key, on)} />
  {/each}
</div>

<div class="orden-box">
  <Setting label="Default vault">
    <Select
      plain
      label="Default vault"
      value={settings.defaultVault ?? ''}
      options={[
        { value: '', label: 'The vault you are in' },
        ...pass.vaults.filter(mayEdit).map((one) => ({ value: one.id, label: one.name })),
      ]}
      onchange={(value: string) => pass.setSetting('defaultVault', value === '' ? null : value)}
    />
  </Setting>
</div>

<h3>Excluded sites</h3>
{#each sites as [site, pausedFor] (site)}
  <div class="orden-box">
    <Setting label={site}>
      <Act icon={X} label="Remove {site}" onclick={() => unpaused(site)} />
    </Setting>
    {#each PAUSES as pause (pause)}
      <SwitchSetting
        label={pauseWord(pause)}
        on={!pausedFor[pause]}
        onchange={(on: boolean) => pass.setSetting('paused', pausedOn(settings.paused, site, { [pause]: !on }))}
      />
    {/each}
  </div>
{/each}
<div class="orden-box">
  <form class="orden-setting" onsubmit={added}>
    <input class="orden-field" placeholder="example.com" aria-label="Site to exclude" bind:value={typed} />
    <button class="orden-chip" type="submit" disabled={!typed.trim()}>Exclude</button>
  </form>
</div>

<style>
  .orden-setting > input.orden-field {
    flex: 1;
  }
</style>
