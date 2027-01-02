<script lang="ts">
  import CircleStop from 'lucide/dist/esm/icons/circle-stop.mjs'
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import { Icon } from '../../../glyphs/src/api'
  import { agoShort, OpenSetting } from '../../../ui-controls/src/api'
  import { menu, prompt, UnreadDot } from '../../../ui-kit/src/api'
  import { region } from '../../../platform/src/api'
  import { held, type HeldRow, tabOf } from './held.svelte'
  import { remote } from './hosts.svelte'
  import { TERMINAL_MARKS } from '../marks'
  import { folderName, shownFolder, terminalMark, terminalName } from '../naming'
  import type { Allowed } from '../running'
  import { shellName, shells } from '../shells.svelte'

  $effect(() => {
    void held.refresh()
    void shells.ask()
  })
  const machine = (host: string) => remote.byId(host)?.name ?? host
  function tint(host: string | null): string | undefined {
    const colour = host === null ? null : remote.byId(host)?.colour
    return colour ? `var(--canvas-${colour})` : undefined
  }
  function shellOf(id: string): string {
    const shell = shells.list.find((one) => one.id === id)
    return shell ? shellName(shell) : (folderName(id) ?? id)
  }
  function named({ key, name, host, program, shell, folder }: HeldRow): string {
    if (name !== null) return name
    if (host !== null) return machine(host)
    return tabOf(key)?.running?.name ?? terminalName({ title: null, program, shell: shellOf(shell), folder })
  }
  function tip(name: string, folder: string | null, elsewhere: boolean): string {
    const path = shownFolder(folder)
    return [name, path && /[\\/]/.test(path) && path, elsewhere && 'Open elsewhere'].filter(Boolean).join('\n')
  }
  async function rename(row: HeldRow) {
    const typed = await prompt.ask('outside', { title: 'Rename', value: named(row), confirmLabel: 'Rename' })
    if (typed !== null) await held.rename(row, typed)
  }
  const idle = $derived(held.idle().length)
  async function sure(title: string, them: string): Promise<Allowed | null> {
    const detail = `What runs in ${them} stops.`
    return (await prompt.confirm('outside', { title, detail, confirmLabel: 'End', danger: true }))
      ? { by: 'person' }
      : null
  }
  const idleNamed = $derived(idle === 1 ? 'End the idle session' : `End ${idle} idle sessions`)
  async function endIdle() {
    const may = await sure(`${idleNamed}?`, 'them')
    if (may) await held.endIdle(may)
  }
  async function end(row: HeldRow) {
    const may = await sure(`End ${named(row)}?`, 'it')
    if (may) await held.end(row, may)
  }
  function more(event: MouseEvent, row: HeldRow) {
    event.preventDefault()
    menu.show(
      'outside',
      event,
      [
        ...(row.ended ? [] : [{ label: 'Rename', icon: Pencil, run: () => void rename(row) }]),
        { label: 'End', icon: CircleStop, danger: true, run: () => void end(row) },
      ],
      { title: named(row) },
    )
  }
</script>

{#snippet state(here: boolean, elsewhere: boolean, last: number)}
  {#if here || elsewhere}
    {@const said = here ? 'Open' : 'Open elsewhere'}
    <span class="state" role="img" aria-label={said}><UnreadDot hollow={!here} /></span>
  {:else if last > 0}
    <small class="orden-row-meta">{agoShort(last, region())}</small>
  {/if}
{/snippet}

{#if held.list.length}
  <h3>Sessions</h3>
  <div class="orden-box">
    {#each held.list as row (row.key)}
      {@const name = named(row)}
      <OpenSetting
        label={name}
        detail={row.host !== null && row.name !== null ? machine(row.host) : undefined}
        title={tip(name, row.folder, row.watched && !row.open)}
        tint={tint(row.host)}
        disabled={row.ended}
        onopen={() => held.open(row)}
        onmenu={(event: MouseEvent) => more(event, row)}
      >
        {#snippet mark()}<Icon icon={null} fallback={TERMINAL_MARKS[terminalMark(row.shell, row.program)]} />{/snippet}
        {#if row.ended}<small class="orden-row-meta">Ended</small>{:else}{@render state(
            row.open,
            row.watched,
            row.last,
          )}{/if}
      </OpenSetting>
    {/each}
  </div>
  {#if idle}
    <button class="orden-action" onclick={() => void endIdle()}>{idleNamed}</button>
  {/if}
{/if}

{#if held.tmux.length}
  <h3>tmux</h3>
  <div class="orden-box">
    {#each held.tmux as row (row.name)}
      <OpenSetting label={row.name} title={tip(row.name, row.folder, row.attached)} onopen={() => held.adopt(row)}>
        {#snippet mark()}<Icon icon={null} fallback={TERMINAL_MARKS[terminalMark('', row.program)]} />{/snippet}
        {@render state(false, row.attached, row.last)}
      </OpenSetting>
    {/each}
  </div>
{/if}

<style>
  .state {
    display: flex;
  }
</style>
