import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const PAGE = readFileSync(new URL('../../../../home.html', import.meta.url), 'utf8')
const SHOWN = [...PAGE.matchAll(/data-scene="(\w+)"/g)].map((found) => found[1] ?? '')
const ANDROID = /<section class="android" id="android">[\s\S]*?<\/section>/.exec(PAGE)?.[0] ?? ''
const ICON =
  /^\.\/src-tauri\/gen\/android\/app\/src\/(notes|todo|chat|track)\/res\/mipmap-xxxhdpi\/ic_launcher\.png\?no-inline$/
const policy = () => /http-equiv="Content-Security-Policy"\s*content="([^"]*)"/.exec(PAGE)?.[1] ?? ''
describe('the home page file', () => {
  test('names its one inline script by hash, and allows nothing else to run', () => {
    const inline = [...PAGE.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((found) =>
      createHash('sha256')
        .update(found[1] ?? '')
        .digest('base64'),
    )
    expect(inline).toHaveLength(1)
    const script = policy()
      .split('; ')
      .find((one) => one.startsWith('script-src '))
    expect(script).toBe(`script-src 'self' 'sha256-${inline[0] ?? ''}'`)
    expect(policy()).toContain("frame-src 'self' https://app.orden.so;")
    expect(policy()).toContain("font-src 'self';")
    expect(policy()).toContain("connect-src 'self' https://api.github.com;")
    expect(policy()).not.toContain('unsafe')
  })
  test('sets its theme before the first paint, from the system', () => {
    const head = PAGE.slice(0, PAGE.indexOf('</head>'))
    expect(head).toContain("matchMedia('(prefers-color-scheme: light)')")
    expect(head.indexOf('dataset.theme')).toBeLessThan(head.indexOf('type="module"'))
  })
  test('loads no font file and no picture but the posters of its displays and the icons of the Android apps', () => {
    expect(PAGE).not.toMatch(/\.woff|\.jpe?g/)
    const pictures = [...PAGE.matchAll(/(?:src|srcset)="([^"]+)"/g)]
      .map((found) => found[1] ?? '')
      .filter((one) => !one.endsWith('.ts'))
    const icons = pictures.filter((one) => ICON.test(one))
    expect(icons).toHaveLength(4)
    expect(pictures.length).toBe(SHOWN.length * 4 + icons.length)
    for (const one of pictures.filter((each) => !icons.includes(each)))
      expect(one).toMatch(/^\.\/src\/lib\/showcase\/posters\/[a-z]+-(?:desktop|phone)-(?:light|dark)\.webp$/)
  })
  test('lists the four Android apps by their names and generated launcher icons, each with its own short link and no version', () => {
    const rows = [...ANDROID.matchAll(/<li class="apk">([\s\S]*?)<\/li>/g)].map((found) => found[1] ?? '')
    expect(rows).toHaveLength(4)
    const apps = ['notes', 'todo', 'chat', 'track']
    const names = ['Orden Notes', 'Orden Todo', 'Orden Chat', 'Orden Track']
    rows.forEach((row, at) => {
      const app = apps[at] ?? ''
      const icon = /src="([^"]+)"/.exec(row)?.[1] ?? ''
      expect(icon).toBe(`./src-tauri/gen/android/app/src/${app}/res/mipmap-xxxhdpi/ic_launcher.png?no-inline`)
      expect(existsSync(new URL(`../../../../${icon.slice(2, -'?no-inline'.length)}`, import.meta.url)), icon).toBe(
        true,
      )
      expect(row).toContain(`<span class="apk-name">${names[at] ?? ''}</span>`)
      const link = /<a\s+class="orden-button[^"]*"\s+data-apk="([a-z]+)"\s+href="([^"]+)"/.exec(row)
      expect(link?.[1]).toBe(app)
      expect(link?.[2]).toBe(`https://orden.so/download/android-${app}?from=apps`)
      expect(row).toMatch(new RegExp(`aria-label="Download ${names[at] ?? ''} for Android"`))
      expect(row).toMatch(/<svg\s+class="button-glyph"[^>]*aria-hidden="true"/)
    })
    expect(ANDROID).not.toMatch(/\d+\.\d+\.\d+|releases\/download|\.apk/)
    expect(policy()).toContain("img-src 'self';")
    expect(ANDROID).not.toContain('apk-note')
  })
  test('gives every display a poster for each width and theme, and every poster is on disk', () => {
    for (const scene of SHOWN) {
      const figure = new RegExp(`data-scene="${scene}"[\\s\\S]*?</figure>`).exec(PAGE)?.[0] ?? ''
      for (const device of ['desktop', 'phone'])
        for (const theme of ['light', 'dark']) {
          const name = `${scene}-${device}-${theme}.webp`
          expect(figure, name).toContain(`posters/${name}`)
          expect(existsSync(new URL(`../posters/${name}`, import.meta.url)), name).toBe(true)
        }
      expect(figure).toMatch(scene === 'flow' ? /fetchpriority="high"/ : /loading="lazy"/)
    }
  })
  test('carries no middle dot or bullet between words', () => {
    const between = new RegExp(`[${String.fromCharCode(0xb7, 0x2022, 0x2014)}]`)
    expect(PAGE).not.toMatch(between)
  })
  test('marks Download and Try it out with their glyphs, hidden from screen readers', () => {
    const buttons = [...PAGE.matchAll(/<a\s+class="orden-button[^"]*"\s+data-(download|app)[^>]*>([\s\S]*?)<\/a\s*>/g)]
    expect(buttons).toHaveLength(4)
    for (const [, kind, inside] of buttons) {
      expect(inside, kind).toMatch(/<svg\s+class="button-glyph"[^>]*aria-hidden="true"/)
      expect(inside, kind).toMatch(
        kind === 'download' ? /<span data-label>\s*Download\s*<\/span>/ : /<span>\s*Try it out\s*<\/span>/,
      )
    }
  })
  test('shows each scene once, and leaves the canvas section out', () => {
    expect(SHOWN).toEqual(['flow', 'markdown', 'pages', 'bubbles', 'ai', 'todos', 'chat'])
    expect(PAGE).not.toMatch(/Lay it out together|posters\/canvas-/)
    expect(existsSync(new URL('../posters/canvas-desktop-dark.webp', import.meta.url))).toBe(false)
  })
  test('calls the Markdown section live collaboration', () => {
    expect(PAGE).toContain('<h2 class="line">Live collaboration.</h2>')
    expect(PAGE).not.toContain('Write side by side')
  })
})
describe('the privacy page file', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const PRIVACY = read('../../../../privacy.html')
  const words = PRIVACY.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  test('is reached from the end of the home page, and offers the mail address as the only contact', () => {
    expect(PAGE).toContain('<a class="text-link" href="/privacy">Privacy</a>')
    const links = [...PRIVACY.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((found) => found[1])
    expect(links).toEqual(['/', 'mailto:contact@orden.so'])
  })
  test('loads nothing from outside, runs the same inline script as the home page, and has no odd separators', () => {
    const script = /<script>([\s\S]*?)<\/script>/
    expect(script.exec(PRIVACY)?.[1]).toBe(script.exec(PAGE)?.[1])
    expect(PRIVACY).toContain(/script-src [^;]*;/.exec(policy())?.[0])
    expect(PRIVACY).toContain("connect-src 'none'; frame-src 'none';")
    expect(PRIVACY).not.toMatch(new RegExp(`[${String.fromCharCode(0xb7, 0x2022, 0x2014)}]`))
  })
  test('names each switch as the app does', () => {
    for (const [label, path] of [
      ['Share anonymous usage data', '../../settings/src/general-pane.ts'],
      ['Send crash and freeze reports', '../../crash-reports/src/shell-parts.ts'],
      ['Delete account', '../../settings/src/places.ts'],
    ] as const) {
      expect(words).toContain(`“${label}”`)
      expect(read(path)).toContain(`'${label}'`)
    }
  })
})
