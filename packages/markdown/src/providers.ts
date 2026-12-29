import { EMBEDDABLE } from './embeddable'

export type Shape = 'video' | number
export interface Provider {
  id: string
  name: string
  mark: 'play' | 'open'
  shape: Shape
  sandbox: string
  allow?: string
}
export interface WebEmbed {
  provider: Provider
  frame: string
  href: string
}
export interface Listed {
  id: string
  name: string
  mark: 'play' | 'open'
  shape: Shape
  hosts: readonly string[]
  frames: readonly (readonly [from: string, to: string])[]
  sandbox?: string
  allow?: string
}
interface Row extends Listed {
  frame?: (url: URL) => string | null
}
const ID = /^[\w-]{1,64}$/
const parts = (url: URL): string[] => url.pathname.split('/').filter(Boolean)
const id = (piece: string | undefined): string | null => (piece !== undefined && ID.test(piece) ? piece : null)
const quoted = (url: URL): string => encodeURIComponent(url.toString())
const YOUTUBE = 'allow-scripts allow-same-origin allow-presentation'
const PLAYER = 'encrypted-media; picture-in-picture; fullscreen'
const ROWS: readonly Row[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    mark: 'play',
    hosts: ['youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'youtu.be'],
    shape: 'video',
    sandbox: YOUTUBE,
    allow: PLAYER,
    frames: [],
    frame: (url) => {
      const path = parts(url)
      const named = url.hostname.endsWith('youtu.be') ? path[0] : (url.searchParams.get('v') ?? undefined)
      const shorts = path[0] === 'shorts' || path[0] === 'embed' || path[0] === 'live'
      const video = id(shorts ? path[1] : named)
      if (video === null) return null
      const at = seconds(url.searchParams.get('t'))
      return `https://www.youtube-nocookie.com/embed/${video}${at === null ? '' : `?start=${at}`}`
    },
  },
  {
    ...{ id: 'vimeo', name: 'Vimeo', mark: 'play', shape: 'video', sandbox: YOUTUBE, allow: PLAYER },
    hosts: ['vimeo.com', 'player.vimeo.com'],
    frames: [[String.raw`^/+(?:video/+)?(\d{1,64})(?:/|$)`, 'https://player.vimeo.com/video/$1']],
  },
  {
    ...{ id: 'x', name: 'X', mark: 'open', shape: 520, sandbox: 'allow-scripts allow-same-origin allow-popups' },
    hosts: ['x.com', 'twitter.com', 'mobile.twitter.com'],
    frames: [
      [String.raw`^/+[^/]+/+status(?:es)?/+(\d{1,64})(?:/|$)`, 'https://platform.twitter.com/embed/Tweet.html?id=$1'],
    ],
  },
  {
    ...{ id: 'spotify', name: 'Spotify', mark: 'play', shape: 152, sandbox: YOUTUBE, allow: 'encrypted-media' },
    hosts: ['open.spotify.com', 'spotify.com'],
    frames: [
      [
        String.raw`^/+(?:intl-[^/]*/+)?(track|album|playlist|episode|show|artist)/+([\w-]{1,64})(?:/|$)`,
        'https://open.spotify.com/embed/$1/$2',
      ],
    ],
  },
  {
    ...{ id: 'soundcloud', name: 'SoundCloud', mark: 'play', shape: 166, sandbox: YOUTUBE },
    hosts: ['soundcloud.com'],
    frames: [['^/+[^/]+/+[^/]', 'https://w.soundcloud.com/player/?url=$url']],
  },
  {
    ...{ id: 'figma', name: 'Figma', mark: 'open', shape: 'video', sandbox: YOUTUBE },
    hosts: ['figma.com'],
    frames: [['^/+(?:file|design|proto|board|slides)(?:/|$)', 'https://www.figma.com/embed?embed_host=orden&url=$url']],
  },
  {
    ...{ id: 'codepen', name: 'CodePen', mark: 'open', shape: 400, sandbox: 'allow-scripts allow-same-origin' },
    hosts: ['codepen.io'],
    frames: [
      [
        String.raw`^/+([\w.-]{1,80})/+(?:pen|details)/+([\w-]{1,64})(?:/|$)`,
        'https://codepen.io/$1/embed/$2?default-tab=result',
      ],
    ],
  },
  {
    ...{ id: 'loom', name: 'Loom', mark: 'play', shape: 'video', sandbox: YOUTUBE, allow: PLAYER },
    hosts: ['loom.com'],
    frames: [[String.raw`^/+(?:share|embed)/+([\w-]{1,64})(?:/|$)`, 'https://www.loom.com/embed/$1']],
  },
  {
    id: 'maps',
    name: 'Google Maps',
    mark: 'open',
    hosts: ['google.com', 'maps.google.com', 'goo.gl', 'maps.app.goo.gl'],
    shape: 'video',
    sandbox: YOUTUBE,
    frames: [],
    frame: (url) => {
      if (url.hostname.endsWith('goo.gl')) return null
      const path = parts(url)
      if (path[0] !== 'maps' && url.pathname !== '/maps') return null
      const asked = url.searchParams.get('q') ?? placeOf(path) ?? pointOf(url.pathname)
      return asked === null ? null : `https://www.google.com/maps?q=${encodeURIComponent(asked)}&output=embed`
    },
  },
]
function placeOf(path: readonly string[]): string | null {
  if (path[1] !== 'place' || path[2] === undefined) return null
  try {
    return decodeURIComponent(path[2]).replace(/\+/g, ' ') || null
  } catch {
    return null
  }
}
function pointOf(pathname: string): string | null {
  const found = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(pathname)
  return found === null ? null : `${found[1]},${found[2]}`
}
function seconds(written: string | null): number | null {
  if (written === null) return null
  const plain = /^(\d+)s?$/.exec(written)
  if (plain) return Number(plain[1])
  const parsed = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(written)
  if (!parsed || parsed[0] === '') return null
  const total = Number(parsed[1] ?? 0) * 3600 + Number(parsed[2] ?? 0) * 60 + Number(parsed[3] ?? 0)
  return total > 0 ? total : null
}
const hostOf = (url: URL): string => url.hostname.toLowerCase().replace(/^www\./, '')
const LISTED = 'allow-scripts'
const PIECE = /^[\w.:=@~-]{1,120}$/
function filled(template: string, found: RegExpExecArray, url: URL): string | null {
  for (const marker of template.matchAll(/\$\d/g)) {
    const piece = found[Number(marker[0].slice(1))]
    if (piece === undefined || !PIECE.test(piece)) return null
  }
  return template.replace(/\$(?:path|url|\d)/g, (marker) => {
    if (marker === '$path') return url.pathname
    if (marker === '$url') return quoted(url)
    return found[Number(marker.slice(1))] ?? ''
  })
}
function listedFrame(row: Listed, url: URL): string | null {
  for (const [from, to] of row.frames) {
    const found = new RegExp(from).exec(url.pathname)
    if (found === null) continue
    const frame = filled(to, found, url)
    if (frame !== null) return frame
  }
  return null
}
const providerOf = ({ id, name, mark, shape, sandbox = LISTED, allow }: Listed): Provider => ({
  ...{ id, name, mark, shape, sandbox },
  ...(allow === undefined ? {} : { allow }),
})
const EVERY: readonly Row[] = [...ROWS, ...EMBEDDABLE]
export function webEmbed(address: string): WebEmbed | null {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  const host = hostOf(url)
  for (const row of EVERY) {
    if (!row.hosts.includes(host)) continue
    const frame = row.frame ? row.frame(url) : listedFrame(row, url)
    if (frame !== null) return { provider: providerOf(row), frame, href: url.toString() }
  }
  return null
}
export const providers = (): Provider[] => EVERY.map(providerOf)
