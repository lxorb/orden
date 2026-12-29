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

<div class="pass-stack">
  {#each FLAGS as [key, label] (key)}
    <SwitchSetting class="pass-row" {label} on={settings[key]} onchange={(on: boolean) => pass.setSetting(key, on)} />
  {/each}
</div>

<div class="pass-stack">
  <Setting class="pass-row" label="Default vault">
    <Select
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

<h3 class="orden-section">Excluded sites</h3>
<div class="pass-stack">
  {#each sites as [site, pausedFor] (site)}
    <div class="site">
      <div class="site-head">
        <span class="host">{site}</span>
        <Act icon={X} label="Remove {site}" onclick={() => unpaused(site)} />
      </div>
      <div class="pauses">
        {#each PAUSES as pause (pause)}
          <SwitchSetting
            class="pass-row"
            label={pauseWord(pause)}
            on={!pausedFor[pause]}
            onchange={(on: boolean) => pass.setSetting('paused', pausedOn(settings.paused, site, { [pause]: !on }))}
          />
        {/each}
      </div>
    </div>
  {/each}
  <form class="add" onsubmit={added}>
    <input class="orden-field is-value" placeholder="example.com" aria-label="Site to exclude" bind:value={typed} />
    <button class="orden-chip" type="submit" disabled={!typed.trim()}>Exclude</button>
  </form>
</div>

<style>
  .site + .site,
  .site + .add {
    border-top: 1px solid var(--line);
  }
  .site-head {
    display: flex;
    align-items: center;
    padding: var(--space-2) var(--space-2) 0 var(--space-3);
  }
  .host {
    flex: 1;
    font-weight: var(--weight-strong);
    color: var(--text-strong);
    font-size: var(--text-row);
  }
  .pauses {
    padding-inline-start: var(--space-3);
  }
  .add {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }
  .orden-section {
    margin: var(--space-3) 0 0;
  }
</style>
