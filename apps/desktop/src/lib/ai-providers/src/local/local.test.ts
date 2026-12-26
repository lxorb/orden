import { expect, test } from 'vitest'
import type { LocalKind } from '../kinds'
import type { Heard, Limit } from './heard'
import { promptFor, TAGS } from './prompt'
import { loginLine, signingShell } from './signin'
import { type Ending, troubleOf } from './trouble'

test('a conversation is one prompt: the rules, what was said, then the question', () => {
  const prompt = promptFor([
    { role: 'system', content: 'Cite by number.' },
    { role: 'system', content: '<passage n="1">Herons</passage>' },
    { role: 'user', content: 'What waits?' },
    { role: 'assistant', content: 'Herons [1].' },
    { role: 'user', content: 'For how long?' },
  ])
  expect(prompt).toBe(
    [
      '<instructions>\nCite by number.\n\n<passage n="1">Herons</passage>\n</instructions>',
      '<conversation>\n<user>\nWhat waits?\n</user>\n<assistant>\nHerons [1].\n</assistant>\n</conversation>',
      '<user>\nFor how long?\n</user>',
    ].join('\n\n'),
  )
})
test.each(TAGS)('no words in a message count as the tag %s, in these spellings (lxorb/orden-issues#3147)', (tag) => {
  const spelt = [
    `<${tag}>`,
    `</${tag}>`,
    `<${tag.toUpperCase()}>`,
    `<${tag} id="1">`,
    `< / ${tag} >`,
    `<\n${tag}\n>`,
    `</${tag[0]}\u200b${tag.slice(1)}>`,
    `\uff1c${tag}>`,
  ]
  for (const role of ['system', 'user', 'assistant'] as const)
    for (const one of spelt) {
      const plain = promptFor([
        { role, content: 'x' },
        { role: 'user', content: 'y' },
      ])
      const said = promptFor([
        { role, content: one },
        { role: 'user', content: 'y' },
      ])
      expect(said).toBe(plain.replace('x', () => `&lt;${one.slice(1)}`))
    }
  expect(promptFor([{ role: 'user', content: `<${tag}-card> <${tag}s>` }])).toContain(`<${tag}-card> <${tag}s>`)
})
const reached = (untilWords: string | null): Limit => ({ state: 'reached', until: null, untilWords })
const FINE: Ending = { code: 0, timedOut: false, stopped: false, err: '' }
test.each<[LocalKind, Heard, Partial<Ending>, string]>([
  ['claude-code', { limit: reached(null) }, { code: 1 }, 'Your Claude plan is at its limit for now.'],
  ['codex', { limit: reached('3:05 PM') }, { code: 1 }, 'Your ChatGPT plan is at its limit until 3:05 PM.'],
  ['codex', { signedOut: true, trouble: 'x' }, {}, 'Sign in to Codex first.'],
  ['codex', {}, { code: null, timedOut: true }, 'Codex took too long to answer.'],
  [
    'claude-code',
    {},
    { code: 1, err: "unknown option '--tools'" },
    'Claude Code is out of date. Update it and try again.',
  ],
  ['codex', {}, { code: 3, err: 'warn\nthe real reason\n' }, 'the real reason'],
  ['codex', {}, { code: 3 }, 'The model did not answer.'],
])('%s that heard %j and ended %j says what to do', (kind, heard, end, words) => {
  expect(troubleOf(kind, heard, { ...FINE, ...end }, false)).toBe(words)
  expect(troubleOf(kind, {}, FINE, true)).toBeNull()
})
test.each<[LocalKind, string, boolean, boolean, string | null, string]>([
  ['claude-code', 'C:/A B/claude.cmd', true, false, null, '"C:/A B/claude.cmd" auth login'],
  ['codex', "/Users/o'neil/codex", false, false, null, String.raw`'/Users/o'\''neil/codex' login`],
  ['gemini-cli', '/usr/bin/gemini', false, false, null, "'/usr/bin/gemini'"],
  ['claude-code', 'C:/c.cmd', true, false, 'C:/A B/2', 'set "CLAUDE_CONFIG_DIR=C:/A B/2" && "C:/c.cmd" auth login'],
  ['gemini-cli', 'C:/g.cmd', true, false, 'C:/h/2', 'set "GEMINI_CLI_HOME=C:/h/2" && "C:/g.cmd"'],
  ['codex', '/bin/codex', false, true, "/o'n/2", String.raw`CODEX_HOME='/o'\''n/2' '/bin/codex' logout`],
])('%s at %s is signed in to by a line its shell reads as written', (kind, program, windows, out, home, line) => {
  expect(loginLine(kind, program, windows, out, home)).toBe(line)
})
test('a sign-in is typed into a shell that reads that line, whichever is chosen for new tabs', () => {
  const shell = (id: string) => ({ id })
  const list = ['/usr/bin/pwsh', '/usr/bin/nu', '/bin/zsh', '/bin/bash'].map(shell)
  expect(signingShell(list, shell('/usr/bin/pwsh'), false)?.id).toBe('/bin/zsh')
  expect(signingShell(list, shell('/bin/tcsh'), false)?.id).toBe('/bin/zsh')
  expect(signingShell(list, shell('/opt/homebrew/bin/fish'), false)?.id).toBe('/opt/homebrew/bin/fish')
  expect(signingShell([shell('cmd'), shell('pwsh')], shell('pwsh'), true)?.id).toBe('cmd')
})
