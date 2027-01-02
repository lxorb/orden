<script lang="ts">
  import CircleStop from 'lucide/dist/esm/icons/circle-stop.mjs'
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import { Icon } from '../../../glyphs/src/api'
  import { agoShort } from '../../../ui-controls/src/api'
  import { longPress, menu, prompt } from '../../../ui-kit/src/api'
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
    <span class="dot" class:is-here={here} role="img" aria-label={said}></span>
  {:else if last > 0}
    <small>{agoShort(last, region())}</small>
  {/if}
{/snippet}

{#if held.list.length}
  <h3>Sessions</h3>
  <div class="orden-box">
    {#each held.list as row (row.key)}
      {@const name = named(row)}
      <div class="orden-setting session" class:pressable={!row.ended} role="group" aria-label={name}>
        <button
          class="orden-text open"
          disabled={row.ended}
          title={tip(name, row.folder, row.watched && !row.open)}
          onclick={() => held.open(row)}
          oncontextmenu={(event) => more(event, row)}
          use:longPress={(event) => more(event, row)}
        >
          <span class="orden-setting-mark" style:color={tint(row.host)} aria-hidden="true">
            <Icon icon={null} fallback={TERMINAL_MARKS[terminalMark(row.shell, row.program)]} />
          </span>
          <span class="orden-one-line">{name}</span>
          {#if row.host !== null && row.name !== null}<small class="orden-one-line">{machine(row.host)}</small>{/if}
        </button>
        {#if row.ended}<small>Ended</small>{:else}{@render state(row.open, row.watched, row.last)}{/if}
        <button
          class="orden-glyph more"
          title="More"
          aria-label="More"
          aria-haspopup="menu"
          onclick={(event) => more(event, row)}
        >
          <svg viewBox="0 0 13 13"
            ><circle cx="3" cy="6.5" r="1" /><circle cx="6.5" cy="6.5" r="1" /><circle cx="10" cy="6.5" r="1" /></svg
          >
        </button>
      </div>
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
      <div class="orden-setting session pressable">
        <button class="orden-text open" title={tip(row.name, row.folder, row.attached)} onclick={() => held.adopt(row)}>
          <span class="orden-setting-mark" aria-hidden="true">
            <Icon icon={null} fallback={TERMINAL_MARKS[terminalMark('', row.program)]} />
          </span>
          <span class="orden-one-line">{row.name}</span>
        </button>
        {@render state(false, row.attached, row.last)}
      </div>
    {/each}
  </div>
{/if}

<style>
  .session {
    position: relative;
    flex-wrap: nowrap;
  }
  .open {
    flex: 1;
    align-self: stretch;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .open::after {
    content: '';
    position: absolute;
    inset: 0;
  }
  .more {
    position: relative;
    z-index: 1;
  }
  small {
    color: var(--muted);
    font-size: var(--text-xs);
    white-space: nowrap;
  }
  .more svg {
    fill: currentColor;
    stroke: none;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border: 1.5px solid var(--accent);
    border-radius: 50%;
  }
  .dot.is-here {
    background: var(--accent);
  }
</style>
