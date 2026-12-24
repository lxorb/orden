import type { Pair } from '@orden/sync-core/sim'
import { expect, test } from 'vitest'
import { beside, engine, EITHER_WAY, otherDice } from '../beside'
import { crowdOf } from './walk'

const mix: Pair['old']['mix'] = crowdOf(process.env.SIM_MIX) ?? 'words'
const from = Number(process.env.SIM_FROM ?? 1)
const count = Math.ceil(Number(process.env.SIM_SEEDS ?? 10_000) / 40)
const old: Pair['old'] = { ...engine, mix }
test(`${String(count)} ${mix} walks of the engine beside itself from ${String(from)}`, async () => {
  expect(await beside({ old, now: old }, from, count)).toEqual({ said: '', ended: {} })
}, 0)
test(`${String(count)} ${mix} walks of the engine beside itself with other dice from ${String(from)}`, async () => {
  const pair = { old, now: { ...otherDice, mix }, known: EITHER_WAY, onlyWhole: true }
  const { said, ended } = await beside(pair, from, count)
  expect(said).toBe('')
  const before = Object.values(ended).reduce((sum, one) => sum + one, 0)
  expect(before, JSON.stringify(ended)).toBeLessThan(count / 2)
}, 0)
