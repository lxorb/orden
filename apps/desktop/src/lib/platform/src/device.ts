import { keep, storedText } from './stored'
import { isMobile, isNative, platform } from './tauri'

const STORAGE_KEY = 'orden:device'
const LONGEST = 40
const SYSTEMS: Readonly<Record<string, string>> = {
  windows: 'Windows',
  macos: 'Mac',
  linux: 'Linux',
  android: 'Android',
}
const AGENTS: readonly (readonly [RegExp, string])[] = [
  [/Windows/i, 'Windows'],
  [/Android/i, 'Android'],
  [/iPhone|iPad/i, 'iOS'],
  [/Mac OS X|Macintosh/i, 'Mac'],
  [/Linux/i, 'Linux'],
]
export function browserEngine(agent: string): 'gecko' | 'chromium' | 'webkit' | 'other' {
  if (agent.includes('Firefox/')) return 'gecko'
  if (/Chrom(e|ium)\//.test(agent)) return 'chromium'
  if (agent.includes('Safari/')) return 'webkit'
  return 'other'
}
export function systemName(): string | undefined {
  if (platform() !== 'ios') return SYSTEMS[platform()]
  return Math.min(screen.width, screen.height) > 500 ? 'iPad' : 'iPhone'
}
function worked(): string {
  if (platform() === 'ios') return systemName() ?? ''
  const shape = isNative ? (isMobile ? 'phone' : 'desktop') : 'browser'
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const system = systemName() ?? AGENTS.find(([said]) => said.test(agent))?.[1]
  return system ? `${system} ${shape}` : shape
}
let held: string | null = null
export function deviceName(): string {
  if (held !== null) return held
  const saved = storedText(STORAGE_KEY)
  held = (saved ?? worked()).slice(0, LONGEST)
  if (saved === null) keep(STORAGE_KEY, held)
  return held
}
