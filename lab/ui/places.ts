import type { IconName } from './icons'

export interface Place {
  icon: IconName
  name: string
  file?: string
  url?: string
}

export const SAMPLES: Place[] = [
  { icon: 'film', name: 'Video and sound', file: 'video.html' },
  { icon: 'gif', name: 'Moving pictures', file: 'gifs.html' },
  { icon: 'brush', name: 'Animation', file: 'motion.html' },
  { icon: 'form', name: 'Form and questions', file: 'form.html' },
  { icon: 'long', name: 'Long page', file: 'long.html' },
  { icon: 'drag', name: 'Drag and drop', file: 'drag.html' },
  { icon: 'pen', name: 'Pen and touch', file: 'pen.html' },
]

export const SITES: Place[] = [
  { icon: 'chat', name: 'WhatsApp Web', url: 'https://web.whatsapp.com/' },
  { icon: 'play', name: 'YouTube', url: 'https://www.youtube.com/' },
  { icon: 'key', name: 'Google sign-in', url: 'https://accounts.google.com/' },
  { icon: 'globe', name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Special:Random' },
]

export function addressOf(text: string): string {
  const said = text.trim()
  if (/^[a-z][a-z\d+.-]*:/i.test(said) && !/^localhost:|^[\w.-]+:\d+/.test(said)) return said
  if (/^(localhost|[\d.]+)(:\d+)?(\/|$)/.test(said)) return `http://${said}`
  if (!/\s/.test(said) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/|$)/i.test(said)) return `https://${said}`
  return `https://www.google.com/search?q=${encodeURIComponent(said)}`
}
