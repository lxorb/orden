import { globalShortcut } from 'electron'

const NAMED: Readonly<Record<string, string>> = {
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  backquote: '`',
  backslash: '\\',
  bracketleft: '[',
  bracketright: ']',
  comma: ',',
  equal: '=',
  minus: '-',
  period: '.',
  quote: "'",
  semicolon: ';',
  slash: '/',
}
export function electronAccelerator(said: string): string {
  const parts = said.split('+')
  const key = parts.pop() ?? ''
  const letter = /^Key([A-Z])$/i.exec(key)?.[1] ?? /^Digit([0-9])$/i.exec(key)?.[1]
  return [...parts, letter ?? NAMED[key.toLowerCase()] ?? key].join('+')
}
export class Hotkeys {
  readonly #pressed: (accelerator: string) => void
  constructor(pressed: (accelerator: string) => void) {
    this.#pressed = pressed
  }
  hold(said: string, on: boolean): boolean {
    const accelerator = electronAccelerator(said)
    if (!on) {
      globalShortcut.unregister(accelerator)
      return false
    }
    return globalShortcut.register(accelerator, () => {
      this.#pressed(said)
    })
  }
}
