import { type EditorView, ViewPlugin } from '@codemirror/view'
import { unescaped } from '@orden/markdown/html'
import { given } from './given'

export interface LinkPress extends Modified {
  button: number
  shiftKey: boolean
  altKey?: boolean
}
export const linkOpener = given<(href: string, press: LinkPress) => void>((href) => {
  if (hrefOf(href) !== null) window.open(href, '_blank', 'noopener')
})
export function hrefOf(target: string): string | null {
  const trimmed = target.trim()
  if (/^(?:(?:https?|mailto|tel):|\/\/)/i.test(trimmed)) return trimmed
  if (/^orden:\/\/chat\//i.test(trimmed)) return trimmed
  if (/^orden:\/\/settings\/import\/?$/i.test(trimmed)) return trimmed
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`
  return null
}
const EMAIL = /^[^\s@<>()[\]:/]+@[^\s@<>()[\]/]+\.[^\s@<>()[\]/]+$/
export function bareHref(written: string): string {
  if (/^www\./i.test(written) || /^[a-z][a-z\d+.-]*:/i.test(written)) return written
  return EMAIL.test(written) ? `mailto:${written}` : written
}
export function linkDestination(written: string): string {
  const trimmed = written.trim()
  return trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1) : unescaped(trimmed)
}
export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
export const linkTitle = (href: string): string =>
  `${href}\n${MAC ? '⌘-click to open the link' : 'Ctrl+Click to open the link'}`
export interface Modified {
  ctrlKey: boolean
  metaKey: boolean
}
export const modifier = (event: Modified): boolean => (MAC ? event.metaKey : event.ctrlKey)
export const modifierHeld = (): boolean => held
let held = false
export const modifierWatch = ViewPlugin.fromClass(
  class {
    constructor(private readonly view: EditorView) {
      window.addEventListener('keydown', this.watch, true)
      window.addEventListener('keyup', this.watch, true)
      window.addEventListener('blur', this.drop)
    }
    private readonly watch = (event: KeyboardEvent) => {
      held = modifier(event)
      this.mark()
    }
    private readonly drop = () => {
      held = false
      this.mark()
    }
    update() {
      this.mark()
    }
    private mark() {
      this.view.contentDOM.classList.toggle('orden-modifier', held)
    }
    destroy() {
      window.removeEventListener('keydown', this.watch, true)
      window.removeEventListener('keyup', this.watch, true)
      window.removeEventListener('blur', this.drop)
    }
  },
)
