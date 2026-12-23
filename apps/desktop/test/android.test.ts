import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { code, SOURCE, walk } from './files'

const APP = join(import.meta.dirname, '../src-tauri/gen/android/app')
const RES = join(APP, 'src/main/res')
const KOTLIN = join(APP, 'src/main/java/so/orden/Orden')
const read = (...parts: string[]) => readFileSync(join(...parts), 'utf8')
const manifest = read(APP, 'src/main/AndroidManifest.xml')
const activity = read(KOTLIN, 'MainActivity.kt')
const widgets = read(KOTLIN, 'Widgets.kt') + read(KOTLIN, 'TodayWidget.kt')
const tiles = read(KOTLIN, 'Tiles.kt')
const page = walk(SOURCE, code)
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n')
const found = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((one) => one[1] ?? '')

test('Android copies nothing out of the app: no cloud backup and no transfer to a new phone', () => {
  expect(manifest).toContain('android:allowBackup="false"')
  expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"')
  expect(read(RES, 'xml/data_extraction_rules.xml')).toMatch(/<cloud-backup>[\s\S]*<device-transfer>/)
})
test('the app asks the phone for these permissions and no other, and not for the camera', () => {
  expect(found(manifest, /uses-permission android:name="android\.permission\.([^"]+)"/g)).toEqual([
    'INTERNET',
    'RECORD_AUDIO',
    'MODIFY_AUDIO_SETTINGS',
    'POST_NOTIFICATIONS',
    'SCHEDULE_EXACT_ALARM',
    'RECEIVE_BOOT_COMPLETED',
  ])
})
test('another app shares a file into a space, and never has Orden open one where it lies', () => {
  const views = found(manifest, /<intent-filter>([\s\S]*?)<\/intent-filter>/g).filter((one) =>
    one.includes('android.intent.action.VIEW"'),
  )
  expect(views.map((one) => found(one, /android:scheme="([^"]+)"/g))).toEqual([['${ordenScheme}']])
  expect(manifest).not.toMatch(/android:scheme="(?:content|file)"/)
})
test('a turn, a keyboard, a language or a text size never starts the activity again, which would lose what is typed', () => {
  expect(found(manifest, /android:configChanges="([^"]+)"/g)[0]?.split('|')).toEqual(
    expect.arrayContaining([
      ...['orientation', 'screenSize', 'smallestScreenSize', 'screenLayout', 'uiMode'],
      ...['keyboard', 'keyboardHidden', 'locale', 'fontScale', 'density'],
    ]),
  )
})
test('a press from a tile, widget or reminder is acted on only when the app sealed it', () => {
  const reading = /private fun read\(intent: Intent\?\)[\s\S]*?\n {2}\}/.exec(activity)?.[0] ?? ''
  const sealed = reading.indexOf('sealedBy(this, intent)')
  expect(sealed).toBeGreaterThan(-1)
  for (const extra of ['EXTRA_COMMAND', 'EXTRA_OPEN', 'EXTRA_TICK', 'Reminders.carried'])
    expect(reading.indexOf(extra), extra).toBeGreaterThan(sealed)
  const sent = readdirSync(KOTLIN)
    .map((name) => read(KOTLIN, name))
    .join('\n')
  const made = sent.match(/Intent\(\w+, MainActivity::class\.java\)/g) ?? []
  expect(made.length).toBeGreaterThan(3)
  expect(sent.match(/MainActivity\.sealed\(\s*\w+,\s*Intent\(\w+, MainActivity::class\.java\)/g)).toHaveLength(
    made.length,
  )
})
test('the tiles and widgets send exactly the commands the page runs from a press', () => {
  const sent = [
    ...found(tiles, /override val command = "([\w.-]+)"/g),
    ...found(widgets, /command\(context, "([\w.-]+)"/g),
  ]
  const handed = found(read(SOURCE, 'lib/mobile/src/handed.ts'), /HANDED[^[]*\[([^\]]*)\]/g)[0] ?? ''
  expect(new Set(sent)).toEqual(new Set(found(handed, /'([\w.-]+)'/g)))
})
test('each widget has a row for everything the page sends it', () => {
  const most = Number(/const MOST = (\d+)/.exec(read(SOURCE, 'lib/mobile/src/widgets.svelte.ts'))?.[1])
  const rows = Array.from({ length: most }, (_, at) => String(at))
  expect(rows.length).toBeGreaterThan(0)
  expect(found(read(RES, 'layout/widget_notes.xml'), /@\+id\/orden_row_(\d+)/g)).toEqual(rows)
  expect(found(widgets, /R\.id\.orden_row_(\d+)/g)).toEqual(rows)
  for (const kind of ['row', 'box', 'text']) {
    const ids = new RegExp(`orden_today_${kind}_(\\d+)`, 'g')
    expect(found(read(RES, 'layout/widget_today.xml'), ids), kind).toEqual(rows)
    expect(found(read(KOTLIN, 'TodayWidget.kt'), ids), kind).toEqual(rows)
  }
})
describe('the bridge the page talks over', () => {
  const methods = found(activity, /@JavascriptInterface\s+fun\s+(\w+)/g)
  const HARMLESS = ['insets', 'askForTheFrame', 'bars', 'dictates', 'exactAlarms', 'askExactAlarms', 'drawn']
  test('is the same list on both sides', () => {
    const [bridge = ''] = read(SOURCE, 'lib/platform/src/mobile-bridge.ts').split('export function')
    const typed = found(bridge, /^ {2}(\w+)\(/gm)
    expect(methods.length).toBeGreaterThan(5)
    expect(methods.sort()).toEqual(typed.sort())
  })
  test('wants the word of this launch, which only the page of the app is told, for all but how the window looks', () => {
    expect(activity).toContain('private val frame: String = UUID.randomUUID()')
    const open = methods.filter(
      (name) => !new RegExp(`fun ${name}\\(\\s*said: String[\\s\\S]{0,200}?said [!=]= frame`).test(activity),
    )
    expect(open.sort()).toEqual(HARMLESS.sort())
  })
  test('is answered by the page wherever the activity calls it, and is kept whole by a release build', () => {
    const called = found(activity, /window\.(__orden\w+)/g)
    expect(called.length).toBeGreaterThan(2)
    expect(called.filter((name) => !page.includes(`answer('${name}'`))).toEqual([])
    const kept = read(APP, 'proguard-rules.pro')
    expect(kept).toContain('class so.orden.Orden.MainActivity$Bridge')
    expect(kept).toContain('@android.webkit.JavascriptInterface <methods>')
  })
})
