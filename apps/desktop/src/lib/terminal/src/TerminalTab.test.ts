import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const SOURCE = readFileSync(join(import.meta.dirname, './TerminalTab.svelte'), 'utf8')
const XTERM = readFileSync(createRequire(import.meta.url).resolve('@xterm/xterm/css/xterm.css'), 'utf8')
test("xterm.js's layers stay inside the screen, so the status veil over it blurs all of them", () => {
  expect(XTERM).toMatch(/\.xterm \.xterm-helpers \{[^}]*z-index: 5;/)
  expect(SOURCE).toMatch(/ {2}\.place \{[^}]*isolation: isolate;/)
})
test('xterm.js shows its scroll bar for every line that comes, and the terminal only by hand or under the pointer (lxorb/orden-issues#3103)', () => {
  expect(XTERM).toMatch(/\.xterm \.xterm-scrollable-element > \.scrollbar \{/)
  expect(SOURCE).toMatch(
    /\.place:not\(:hover, \[data-by-hand\]\) :global\(\.xterm-scrollable-element > \.scrollbar\) \{\s*opacity: 0;/,
  )
})
test("xterm.js's viewport is black, and the terminal takes the black off", () => {
  expect(XTERM).toMatch(/\.xterm \.xterm-viewport \{[^}]*background-color: #000/)
  expect(SOURCE).toMatch(/:global\(\.xterm-viewport\) \{\s*background-color: transparent;/)
})
