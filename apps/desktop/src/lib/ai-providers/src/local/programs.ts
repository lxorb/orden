import type { ModelInfo } from '../chat/types'
import type { LocalKind } from '../kinds'
import { record, text } from '../read'
import { claudeModels, claudeReader, claudeStanding } from './claude'
import { codexModels, codexReader, codexStanding } from './codex'
import { geminiModels, geminiReader, geminiStanding } from './gemini'
import type { Heard, SignIn, Standing } from './heard'

interface Program {
  reader(): (line: string) => Heard
  standing(out: string, err: string, fine: boolean): SignIn
  models(listed: unknown): ModelInfo[]
  signIn: string
  signOut: string
  home: string
  install: string
  usage: string
}
export const PROGRAMS: Record<LocalKind, Program> = {
  'claude-code': {
    reader: claudeReader,
    standing: claudeStanding,
    models: claudeModels,
    signIn: 'auth login',
    signOut: 'auth logout',
    home: 'CLAUDE_CONFIG_DIR',
    install: 'https://code.claude.com/docs/en/setup',
    usage: 'https://claude.ai/settings/usage',
  },
  codex: {
    reader: codexReader,
    standing: codexStanding,
    models: codexModels,
    signIn: 'login',
    signOut: 'logout',
    home: 'CODEX_HOME',
    install: 'https://developers.openai.com/codex/cli',
    usage: 'https://chatgpt.com/codex/settings/usage',
  },
  'gemini-cli': {
    reader: geminiReader,
    standing: geminiStanding,
    models: geminiModels,
    signIn: '',
    signOut: '',
    home: 'GEMINI_CLI_HOME',
    install: 'https://geminicli.com/docs/get-started/installation/',
    usage: 'https://geminicli.com/docs/resources/quota-and-pricing/',
  },
}
export function standingOf(kind: LocalKind, value: unknown): Standing {
  const { program, out, err, code, timedOut } = record(value)
  const nothing = { program: null, plan: null, account: null }
  if (typeof program !== 'string') return { ...nothing, state: 'missing' }
  if (timedOut === true) return { ...nothing, program, state: 'unknown' }
  return { ...nothing, program, ...PROGRAMS[kind].standing(text(out), text(err), code === 0) }
}
