<script lang="ts">
  import {
    type Base,
    held,
    readReverse,
    readRollup,
    type Rollup,
    ROLLUPS,
    type RollupSpec,
    rollupFormula,
  } from '@orden/bases'
  import { untrack } from 'svelte'
  import { Select } from '../../ui-controls/src/api'
  import { noteKeys, relationsOf } from './columns'
  import { putFormula, renameFormula } from './edit'
  import { followedName } from './followed-name.svelte'
  import type { Kit } from './kit'
  import { propertyName, summaryName } from './words'

  const { kit, column }: { kit: Kit; column?: string | undefined } = $props()
  const live = $derived(kit.live)
  const base = $derived(live.base)
  const relations = $derived([
    ...Object.entries(base?.formulas ?? {})
      .filter(([, source]) => readReverse(source) !== null)
      .map(([name]) => ({ value: `formula.${name}`, label: `← ${name}` })),
    ...relationsOf(live.answer?.groups.flatMap((group) => group.rows) ?? []).map((one) => ({
      value: one,
      label: propertyName(one),
    })),
  ])
  const keys = $derived(noteKeys(base, live.rows))
  const NAMES: Record<Rollup, string> = {
    count: 'Count',
    filled: summaryName('Filled'),
    unique: summaryName('Unique'),
    sum: summaryName('Sum'),
    average: summaryName('Average'),
    median: summaryName('Median'),
    min: summaryName('Min'),
    max: summaryName('Max'),
    range: summaryName('Range'),
    checked: summaryName('Checked'),
    percent: 'Percent ticked',
  }
  const formula = untrack(() => followedName(kit, column?.slice(8)))
  let uncounted = $state('')
  interface Choice {
    relation: string
    property: string
    calc: Rollup
  }
  const rollupIn = (one: Base | null, name = '') => readRollup(held(one?.formulas, name) ?? '')
  const choice = (one: Base | null, name?: string): Choice => ({
    relation: relations[0]?.value ?? '',
    property: uncounted,
    calc: 'count',
    ...rollupIn(one, name),
  })
  const { relation, property, calc } = $derived(choice(base, formula.now))
  const autoName = (spec: RollupSpec) =>
    [propertyName(spec.relation), spec.property, NAMES[spec.calc]].filter(Boolean).join(' ')
  function pick(next: Partial<Choice>) {
    const rows = live.rows
    formula.write((one, at, name) => {
      const { relation, property, calc } = { ...choice(one, name), ...next }
      uncounted = property
      if (!relation) return null
      const spec: RollupSpec = property && calc !== 'count' ? { relation, property, calc } : { relation, calc: 'count' }
      const was = rollupIn(one, name)
      const put = putFormula(one, at, rows, name, autoName(spec), rollupFormula(spec))
      return was && put.name === autoName(was) ? renameFormula(put.base, put.name, autoName(spec)) : put
    })
  }
</script>

<div class="rows">
  <Select label="Rollup" value={relation} options={relations} onchange={(next: string) => pick({ relation: next })} />
  <Select
    label="Property"
    value={property}
    options={[{ value: '', label: 'Notes' }, ...keys.map((one) => ({ value: one, label: one }))]}
    onchange={(next: string) => pick(next ? { property: next } : { property: next, calc: 'count' })}
  />
  <Select
    label="Summary"
    value={calc}
    options={(property ? ROLLUPS : (['count'] as const)).map((one) => ({
      value: one,
      label: NAMES[one],
    }))}
    onchange={(next: string) => pick({ calc: ROLLUPS.find((one) => one === next) ?? calc })}
  />
</div>

<style>
  .rows {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
  }
</style>
