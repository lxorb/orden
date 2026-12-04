export type Asks = string[] | 'allow' | 'deny'
const ASKED: Record<string, string> = {
  geolocation: 'location',
  notifications: 'notifications',
  'clipboard-read': 'clipboard',
  midi: 'midi',
  midiSysex: 'midi',
  pointerLock: 'pointer',
  'display-capture': 'screen',
  'window-management': 'windows',
  'local-fonts': 'fonts',
  fileSystem: 'files',
  keyboardLock: 'media-keys',
}
const GIVEN = new Set(['clipboard-sanitized-write', 'fullscreen'])
const MEDIA: Record<string, string> = { audio: 'microphone', video: 'camera' }
export function asksOf(permission: string, media: readonly string[] = []): Asks {
  if (GIVEN.has(permission)) return 'allow'
  if (permission === 'media') {
    const asks = [...new Set(media.map((one) => MEDIA[one] ?? ''))]
    return asks.length && asks.every(Boolean) ? asks : 'deny'
  }
  const one = ASKED[permission]
  return one ? [one] : 'deny'
}
export type DialogKind = 'alert' | 'confirm' | 'prompt' | 'beforeunload'
const KINDS: readonly string[] = ['alert', 'confirm', 'prompt', 'beforeunload'] satisfies DialogKind[]
export interface Opening {
  url: string
  message: string
  type: string
  defaultPrompt?: string
}
function originOf(url: string): string | null {
  try {
    const { origin } = new URL(url)
    return origin === 'null' ? null : origin
  } catch {
    return null
  }
}
export function dialogOf(
  said: Opening,
): { kind: DialogKind; message: string; default: string | null; origin: string | null } | null {
  if (!KINDS.includes(said.type)) return null
  const origin = originOf(said.url)
  return {
    kind: said.type as DialogKind,
    message: said.message,
    default: said.type === 'prompt' ? (said.defaultPrompt ?? '') : null,
    origin,
  }
}
