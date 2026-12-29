<script lang="ts">
  import { type Automation, type Base, held, readAutomations, withAutomations } from '@orden/bases'
  import { Select } from '../../ui-controls/src/api'
  import { noteKeys } from './columns'
  import { type Changes, edited, having } from './edit'
  import type { Kit } from './kit'
  import { wordChoices } from './words'
  import Adder from './Adder.svelte'
  import Remove from './Remove.svelte'

  const { kit }: { kit: Kit } = $props()
  const live = $derived(kit.live)
  const automations = $derived(live.base ? readAutomations(live.base) : [])
  const keys = $derived(noteKeys(live.base, live.rows))
  const ADDED = ''
  const free = ({ set }: Automation, own?: string) => keys.filter((one) => one === own || held(set, one) === undefined)
  const replaced = (base: Base, shown: readonly Automation[], at: number, next: Automation | null) =>
    withAutomations(base, edited(readAutomations(base), shown, at, next))
  const change = (at: number, next: Automation | null) => kit.changeBase(replaced, automations, at, next)
  const added = (base: Base) =>
    withAutomations(base, [...readAutomations(base), { when: { added: true }, set: {}, kept: {} }])
</script>

{#each automations as automation, at (at)}
  {@const when = automation.when}
  {@const sets = Object.entries(automation.set)}
  {@const put = (next: Changes<Automation>) => change(at, having(automation, next))}
  <div class="automation" class:off={automation.off}>
    <div class="row">
      <button
        type="button"
        class="orden-press switch"
        role="switch"
        aria-checked={!automation.off}
        aria-label="On"
        onclick={() => put({ off: automation.off ? undefined : true })}
        ><span class="orden-switch" class:on={!automation.off} aria-hidden="true"></span></button
      >
      <Select
        label="Automations"
        value={'added' in when ? ADDED : when.property}
        options={[{ value: ADDED, label: 'Row added' }, ...wordChoices(keys)]}
        onchange={(next: string) => put({ when: next === ADDED ? { added: true } : { property: next } })}
      />
      {#if 'property' in when}
        <input
          class="orden-field"
          value={when.is ?? ''}
          aria-label="Value"
          placeholder="="
          onchange={(event) => {
            const is = event.currentTarget.value.trim()
            put({ when: is ? { property: when.property, is } : { property: when.property } })
          }}
        />
      {:else}
        <span></span>
      {/if}
      <Remove onclick={() => change(at, null)} />
    </div>

    {#each sets as [key, value] (key)}
      <div class="row then">
        <span class="mark" aria-hidden="true">→</span>
        <Select
          label="Property"
          value={key}
          options={wordChoices(free(automation, key), key)}
          onchange={(next: string) =>
            put({ set: Object.fromEntries(sets.map(([k, v]) => (k === key ? [next, v] : [k, v]))) })}
        />
        <input
          class="orden-field"
          {value}
          aria-label="Value"
          onchange={(event) => put({ set: { ...automation.set, [key]: event.currentTarget.value } })}
        />
        <Remove onclick={() => put({ set: Object.fromEntries(sets.filter(([k]) => k !== key)) })} />
      </div>
    {/each}
    <div class="row then">
      <span class="mark" aria-hidden="true">→</span>
      <Adder
        label="Add"
        onclick={() => {
          const key = free(automation)[0] ?? 'status'
          put({ set: { ...automation.set, [key]: held(automation.set, key) ?? '' } })
        }}
      />
    </div>
    <div class="row then">
      <span class="mark" aria-hidden="true">→</span>
      <input
        class="orden-field"
        value={automation.move ?? ''}
        aria-label="Move to"
        placeholder="Move to"
        onchange={(event) => put({ move: event.currentTarget.value.trim() || undefined })}
      />
      <input
        class="orden-field"
        value={automation.notify ?? ''}
        aria-label="Notifications"
        placeholder="Notifications"
        onchange={(event) => put({ notify: event.currentTarget.value.trim() || undefined })}
      />
    </div>
  </div>
{/each}

<Adder label="Add" onclick={() => kit.changeBase(added)} />

<style>
  .automation {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding-bottom: var(--space-2);
    border-bottom: 1px solid var(--line);
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .automation.off {
    opacity: 0.55;
  }
  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1.2fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
  }
  .switch {
    display: grid;
    place-items: center;
    padding: 0;
    border: none;
    background: none;
  }
  .mark,
  .switch {
    width: 40px;
  }
  .mark {
    color: var(--muted);
    text-align: center;
  }
  .then > :global(.is-short) {
    grid-column: 2 / 4;
  }
</style>
