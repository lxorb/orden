import type { Load, Why } from '../../crate/src/api'
import type { Mood } from '../../mascot/src/api'

type Act = 'stop' | 'reload'
export interface Look {
  mood: Mood
  line: string
  acts: readonly Act[]
}
const WHYS: Record<Why, { mood: Mood; line: (site: string) => string }> = {
  offline: { mood: 'offline', line: () => 'No internet' },
  unknown: { mood: 'lost', line: (site) => `Can’t find ${site}` },
  refused: { mood: 'nervous', line: (site) => `${site} refused the connection` },
  broken: { mood: 'shocked', line: (site) => `${site} broke off the connection` },
  unreachable: { mood: 'shrug', line: (site) => `${site} isn’t answering` },
  slow: { mood: 'sleepy', line: (site) => `${site} took too long to answer` },
  certificate: { mood: 'suspicious', line: (site) => `${site} can’t prove who it is` },
  blocked: { mood: 'stern', line: () => 'Something on this computer or network blocks this page' },
  loops: { mood: 'crying', line: (site) => `${site} keeps sending this page in circles` },
  download: { mood: 'innocent', line: () => 'This is a download, not a page' },
  stopped: { mood: 'relieved', line: () => 'You stopped this page' },
  empty: { mood: 'bored', line: (site) => `${site} sent an empty answer` },
  other: { mood: 'unsure', line: () => 'This page didn’t load' },
}
export type Showing = { as: 'page' } | ({ as: 'note' | 'card' } & Look)
export function showing(load: Load, site: string): Showing {
  const again = ['reload'] as const
  switch (load.at) {
    case 'waiting':
    case 'shown':
      return { as: 'page' }
    case 'slow': {
      const line = 'This is taking longer than usual'
      return { as: load.over ? 'note' : 'card', mood: 'thinking', line, acts: ['stop', 'reload'] }
    }
    case 'crashed':
      return { as: 'card', mood: 'dizzy', line: 'This page crashed', acts: again }
    case 'failed': {
      const { mood, line } = WHYS[load.why]
      return { as: 'card', mood, line: line(site), acts: again }
    }
  }
}
