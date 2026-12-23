import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const read = (name: string) => readFileSync(join(import.meta.dirname, '../src-tauri', name), 'utf8')
interface Config {
  app: { windows: Record<string, unknown>[] }
  bundle: {
    iOS?: { minimumSystemVersion?: string }
    macOS?: { minimumSystemVersion?: string; entitlements?: string }
  }
}
const base = JSON.parse(read('tauri.conf.json')) as Config
const mac = JSON.parse(read('tauri.macos.conf.json')) as Config
const phone = read('Info.ios.plist')
const says = (plist: string, key: string) => new RegExp(`<key>${key}</key>\\s*<string>[^<]+</string>`).test(plist)
const grants = (plist: string, key: string) => new RegExp(`<key>${key}</key>\\s*<true/>`).test(plist)

test('a Mac and an iPhone say why they ask for a device, without which the system ends the app', () => {
  const asked = ['NSMicrophoneUsageDescription', 'NSSpeechRecognitionUsageDescription', 'NSCameraUsageDescription']
  expect([...asked, 'NSLocalNetworkUsageDescription'].filter((key) => !says(read('Info.plist'), key))).toEqual([])
  expect([...asked, 'NSPhotoLibraryAddUsageDescription'].filter((key) => !says(phone, key))).toEqual([])
})
test('an iPhone app lives in a scene, and its notes are where the Files app shows them', () => {
  expect(phone).toContain('<key>UIApplicationSceneManifest</key>')
  for (const key of [
    'UIApplicationSupportsMultipleScenes',
    'UIFileSharingEnabled',
    'LSSupportsOpeningDocumentsInPlace',
  ])
    expect(grants(phone, key), key).toBe(true)
})
test('the oldest iOS and macOS Orden installs on can read its page', () => {
  const number = (version = '0') => {
    const [major = 0, minor = 0] = version.split('.').map(Number)
    return major * 100 + minor
  }
  expect(number(base.bundle.iOS?.minimumSystemVersion)).toBeGreaterThanOrEqual(1604)
  expect(number(mac.bundle.macOS?.minimumSystemVersion)).toBeGreaterThanOrEqual(1303)
})
test('the signed Mac app may use the microphone, the camera and the dictation runtime it downloads', () => {
  const entitlements = read(mac.bundle.macOS?.entitlements ?? '')
  for (const key of ['device.audio-input', 'device.camera', 'cs.disable-library-validation'])
    expect(grants(entitlements, `com\\.apple\\.security\\.${key}`), key).toBe(true)
})
test('a Mac window is the window of every desktop, but for the traffic lights over its own bar', () => {
  const OWN = ['decorations', 'titleBarStyle', 'hiddenTitle', 'trafficLightPosition']
  const shared = ({ app }: Config) =>
    app.windows.map((window) => Object.fromEntries(Object.entries(window).filter(([key]) => !OWN.includes(key))))
  expect(shared(mac)).toEqual(shared(base))
  expect(mac.app.windows[0]).toMatchObject({ decorations: true, titleBarStyle: 'Overlay', hiddenTitle: true })
})
