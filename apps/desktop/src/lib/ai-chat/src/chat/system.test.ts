import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { MATHS, SYSTEM } from './system'

const crate = readFileSync(
  fileURLToPath(new URL('../../../../../src-tauri/crates/ai/src/ai_cli/args.rs', import.meta.url)),
  'utf8',
)
const crateMaths = /pub const MATHS: &str = "((?:[^"\\]|\\\n)+)";/.exec(crate)?.[1]?.replace(/\\\n/g, '')

test('every chat mode asks for all maths between dollars, inline and on lines of their own', () => {
  expect(MATHS).toContain('$…$ inline and $$…$$ on lines of their own')
  expect(MATHS).toContain('never bare h_j, x₀ or ≤')
  for (const said of Object.values(SYSTEM)) expect(said).toContain(MATHS)
})

test('Claude Code, Codex and Gemini CLI chats are told the same about maths', () => {
  expect(crateMaths).toBe(MATHS)
})
