import { describe, expect, test } from 'vitest'
import * as api from '../src/api'

describe('the status choice', () => {
  test('gives only doors, so nothing loads until a menu or a sheet asks for it', () => {
    expect(Object.keys(api).sort()).toEqual(['availabilityParts', 'statusChoice'])
  })
  test('offers the four statuses, each with its coloured mark', async () => {
    const rows = (await api.availabilityParts()).availabilityRows()
    expect(rows.map((one) => one?.label ?? '---')).toEqual(['Offline', '---', 'Online', 'Away', 'Do not disturb'])
    expect(rows.every((one) => !one || (one.icon?.length === 1 && one.tint))).toBe(true)
  })
})
