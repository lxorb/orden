import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { carried } from '../src/carried'

const MODULE = join(import.meta.dirname, '..', 'module.json')
const LEFT = join(import.meta.dirname, '..', '..', '..', '..', 'left-out.json')
const GLASS = { theme: 'glass', scheme: 'dark' as const, values: { glass: { tint: 40 } }, css: '' }
describe('the look that follows the account', () => {
  test('reaches only modules every phone app carries, so Todo, Chat and Track can follow it too', () => {
    const { dependsOn } = JSON.parse(readFileSync(MODULE, 'utf8')) as { dependsOn: string[] }
    const left = JSON.parse(readFileSync(LEFT, 'utf8')) as Record<string, string[]>
    const missing = Object.entries(left).flatMap(([app, out]) =>
      out.filter((one) => dependsOn.includes(one)).map((one) => `${app}: ${one}`),
    )
    expect(missing).toEqual([])
  })
  test('an app that picks no theme sends its scheme and settings with the theme the account holds', () => {
    const mine = { theme: 'default', scheme: 'light' as const, values: { '*': { accent: 'red' } }, css: '' }
    expect(carried(mine, null)).toEqual(mine)
    expect(carried(mine, GLASS)).toEqual({ ...mine, theme: 'glass', css: '' })
    const rose = { theme: 'file:rose', scheme: 'dark' as const, values: {}, css: ':root{}' }
    expect(carried(mine, rose)).toEqual({ ...mine, theme: 'file:rose', css: ':root{}' })
    expect(carried(mine, { theme: 'file:rose', scheme: 'dark', values: {} })).toEqual({
      theme: 'file:rose',
      scheme: 'light',
      values: mine.values,
    })
  })
})
