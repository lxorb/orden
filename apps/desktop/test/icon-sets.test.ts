import { expect, test } from 'vitest'
import { ICON_SET_IDS, iconSetDefines, iconSets, ORDEN_APPS } from '../app-build'
import listed from '../icon-sets.json'
import { ICON_SETS } from '../src/lib/icons/src/api'

test('an app is built with every icon set there is unless icon-sets.json lists fewer, one flag a set', () => {
  expect(ICON_SETS.map((one) => one.id)).toEqual([...ICON_SET_IDS])
  expect(iconSets('orden')).toEqual(ICON_SET_IDS)
  for (const [app, sets] of Object.entries(listed)) {
    expect(ORDEN_APPS).toContain(app)
    expect(app).not.toBe('orden')
    for (const id of sets) expect(ICON_SET_IDS, app).toContain(id)
  }
  const on = (app: 'orden' | 'chat') => Object.values(iconSetDefines(app)).filter((one) => one === 'true')
  expect(on('orden')).toHaveLength(ICON_SET_IDS.length)
  expect(on('chat')).toHaveLength(listed.chat.length)
})
