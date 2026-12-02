import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { SOURCE } from './files'
import { kindsWhere, TAB_KINDS } from '../src/lib/tab-kinds/src/api'

const read = (name: string) => readFileSync(`${SOURCE}${name}`, 'utf8')
const app = read('App.svelte')
describe('the + button of a touch screen', () => {
  test('stands over documents alone, never over Settings or another page of the app', () => {
    expect(app).toMatch(
      /const fabOver = \(kind[^\n]*\n[^\n]*TAB_KINDS\[kind\]\.fileDocument && !TAB_KINDS\[kind\]\.ownBar/,
    )
    expect(app).toMatch(/const fabShown = \$derived\([^)]*fabOver\(workspace\.active\?\.kind\)/)
    expect(kindsWhere((one) => !one.fileDocument)).toEqual(
      expect.arrayContaining(['settings', 'pass', 'time', 'explorer', 'import']),
    )
    expect(TAB_KINDS.note.fileDocument).toBe(true)
  })
  test('is not drawn over a phone page: the phone list carries its own in the bottom bar', () => {
    expect(app).toMatch(/const fabShown = \$derived\(\s*viewport\.touch && !onPhone/)
    expect(read('lib/phone/src/PhoneTabs.svelte')).toContain("hiddenKinds.offers('note') ? 'New note' : null")
  })
  test('so Settings keeps no room for it', () => {
    expect(read('lib/settings/src/SettingsPanel.svelte')).not.toContain('main.fabbed')
  })
})
