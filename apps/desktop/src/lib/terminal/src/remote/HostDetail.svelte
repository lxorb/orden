<script lang="ts">
  import { prompt } from '../../../ui-kit/src/api'
  import { DetailHead, FieldSetting, Select, Setting, Swatches, SwitchSetting } from '../../../ui-controls/src/api'
  import HostMark from './HostMark.svelte'
  import {
    type About,
    type Change,
    COLOURS,
    destinationOf,
    groupsOf,
    type Host,
    said,
    withAbout,
    withOwn,
    withoutOwn,
  } from './hosts'
  import { remote } from './hosts.svelte'

  const { host, onback, onconfig }: { host: Host; onback: () => void; onconfig: () => void } = $props()
  const address = $derived(host.hostname ? said({ user: host.user, hostname: host.hostname, port: host.port }) : '')
  const about = (change: Change<About>) => void remote.keep((kept) => withAbout(kept, host.id, change))
  const NEW = '\u0000new'
  const groups = $derived(groupsOf(remote.hosts, remote.kept))
  const groupChoices = $derived([
    { value: '', label: 'No group' },
    ...groups.map((group) => ({ value: group, label: group })),
    { value: NEW, label: 'New group' },
  ])
  async function grouped(value: string) {
    if (value !== NEW) {
      about({ group: value || undefined })
      return
    }
    const named = await prompt.ask({ title: 'New group', confirmLabel: 'Add' })
    if (named?.trim()) about({ group: named.trim() })
  }
  const colours = $derived([
    { value: '', label: 'No colour', colour: 'var(--line-strong)' },
    ...COLOURS.map((one) => ({
      value: one,
      label: `Colour ${one}`,
      colour: `var(--canvas-${one})`,
    })),
  ])
  let problem = $state('')
  function placed(typed: string, field: HTMLInputElement) {
    const wanted = destinationOf(typed)
    if (!wanted) {
      problem = 'Not an address'
      field.value = address
      return
    }
    problem = ''
    void remote.keep((kept) =>
      withOwn(kept, host.id, {
        hostname: wanted.hostname,
        user: wanted.user ?? undefined,
        port: wanted.port ?? undefined,
      }),
    )
  }
  function renamed(typed: string, field: HTMLInputElement) {
    if (!typed.trim()) field.value = host.name
    else void remote.keep((kept) => withOwn(kept, host.id, { name: typed.trim() }))
  }
  async function remove() {
    const sure = await prompt.confirm({ title: host.name, confirmLabel: 'Remove', danger: true })
    if (!sure) return
    onback()
    await remote.keep((kept) => withoutOwn(kept, host.id))
  }
</script>

<DetailHead {onback}>
  <HostMark colour={host.colour} />
  <span class="called">
    {#if host.own}
      <input
        class="title orden-title-field"
        value={host.name}
        aria-label="Name"
        spellcheck="false"
        autocomplete="off"
        onchange={(event) => renamed(event.currentTarget.value, event.currentTarget)}
      />
    {:else}
      <span class="title">{host.name}</span>
    {/if}
  </span>
</DetailHead>

<div class="card">
  {#if host.own}
    <FieldSetting
      label="Address"
      mono
      value={address}
      onchange={(event) => placed(event.currentTarget.value, event.currentTarget)}
    />
  {:else}
    <Setting label="Address"><span class="value">{host.detail ?? host.name}</span></Setting>
  {/if}

  <FieldSetting
    label="Command"
    mono
    value={host.command ?? ''}
    placeholder="tmux new -A -s main"
    onchange={(event) => about({ command: event.currentTarget.value.trim() || undefined })}
  />

  <Setting label="Colour">
    <div class="orden-setting-value is-wrapping">
      <Swatches
        options={colours}
        label="Colour"
        chosen={host.colour ?? ''}
        onchoose={(value: string) => about({ colour: (value || undefined) as About['colour'] })}
      />
    </div>
  </Setting>

  <Setting label="Group">
    <Select
      plain
      label="Group"
      value={host.group ?? ''}
      options={groupChoices}
      onchange={(value: string) => void grouped(value)}
    />
  </Setting>

  <SwitchSetting label="Pin" on={host.pinned} onchange={(on: boolean) => about({ pinned: on })} />
</div>

{#if problem}
  <p class="hint bad">{problem}</p>
{/if}

<div class="card">
  {#if host.own}
    <button class="orden-action is-danger" onclick={() => void remove()}>Remove</button>
  {:else if remote.file}
    <button class="orden-action" onclick={onconfig}>Open config</button>
  {/if}
</div>

<style>
  .called {
    flex: 1;
    min-width: 0;
  }
  .title {
    display: block;
    width: 100%;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  span.title {
    padding: 3px 0;
  }
  input.title {
    margin-inline-start: calc(-1px - var(--space-2));
  }
  .value {
    color: var(--muted-strong);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
</style>
