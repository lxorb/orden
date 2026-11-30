import { describe, expect, test } from 'vitest'
import * as api from '../src/api'

describe('the status choice', () => {
  test('gives only doors, so nothing loads until a menu or a sheet asks for it', () => {
    expect(Object.keys(api).sort()).toEqual(['availabilityParts', 'statusChoice'])
  })
  test('offers the four statuses, each with its icon and dot', async () => {
    const rows = (await api.availabilityParts()).availabilityRows()
    expect(rows.map((one) => one.label)).toEqual(['Online', 'Away', 'Do not disturb', 'Offline'])
    expect(rows.every((one) => one.icon && one.dot)).toBe(true)
  })
})
