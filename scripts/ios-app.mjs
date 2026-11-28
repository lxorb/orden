import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ios } from './app-icons.mjs'
import { appTable } from './phone-apps.mjs'

const TAURI = join(fileURLToPath(new URL('..', import.meta.url)), 'apps', 'desktop', 'src-tauri')
const ICON_SET = join(TAURI, 'gen', 'apple', 'Assets.xcassets', 'AppIcon.appiconset')
export const RELEASED_ICONS = join(TAURI, 'icons', 'ios')
export function iosApp(app) {
  const row = appTable().find((one) => one.app === app)
  if (!row)
    throw new Error(
      `no app named ${app}; there are ${appTable()
        .map((one) => one.app)
        .join(' ')}`,
    )
  if (app !== 'orden' && !existsSync(join(TAURI, `tauri.${app}.conf.json`))) {
    throw new Error(`${app} has no tauri.${app}.conf.json to build it with`)
  }
  return row
}
export const configOf = (app) => ({ identifier: iosApp(app).id })
function drawIcons(app) {
  const into = ICON_SET
  iosApp(app)
  if (!existsSync(into)) throw new Error(`${into} is missing; run tauri ios init first`)
  if (app === 'orden') {
    for (const name of readdirSync(RELEASED_ICONS)) copyFileSync(join(RELEASED_ICONS, name), join(into, name))
    return
  }
  for (const [name, bytes] of Object.entries(ios(app))) writeFileSync(join(into, name), bytes)
}
export function wrong(app, info, files) {
  const { id, name, scheme } = iosApp(app)
  const said = []
  if (info.CFBundleIdentifier !== id) said.push(`its id is ${info.CFBundleIdentifier}, not ${id}`)
  const shown = info.CFBundleDisplayName ?? info.CFBundleName
  if (shown !== name) said.push(`it is called ${shown}, not ${name}`)
  const schemes = (info.CFBundleURLTypes ?? []).flatMap((one) => one.CFBundleURLSchemes ?? [])
  if (schemes.join(' ') !== scheme) said.push(`it opens ${schemes.join(' ') || 'no links'}, not ${scheme}://`)
  if (info.CFBundleIcons?.CFBundlePrimaryIcon?.CFBundleIconName !== 'AppIcon') said.push('it names no AppIcon')
  if (!files.some((one) => /^AppIcon60x60@[23]x\.png$/.test(one))) said.push('it carries no home screen icon')
  return said
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [app, mode, built] = process.argv.slice(2)
  if (!app || (mode && (mode !== '--check' || !built))) {
    console.error('usage: node scripts/ios-app.mjs <app> [--check <the built .app>]')
    process.exit(2)
  }
  if (mode === '--check') {
    const plist = execFileSync('plutil', ['-convert', 'json', '-o', '-', join(built, 'Info.plist')], {
      encoding: 'utf8',
    })
    const said = wrong(app, JSON.parse(plist), readdirSync(built))
    for (const one of said) console.error(`${app}: ${one}`)
    if (said.length) process.exit(1)
    console.log(`${app}: ${iosApp(app).id}, ${iosApp(app).name}, ${iosApp(app).scheme}:// and its own icon`)
  } else {
    drawIcons(app)
    console.log(JSON.stringify(configOf(app)))
  }
}
