import { settingsPartsIn } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import type { Place } from './settings-search'
import { isDesktop } from '../../platform/src/api'
import { sections } from './sections'

const ownPlaces = (email: string): Place[] => [
  { section: 'account', label: 'Display name', text: [] },
  { section: 'account', label: 'Email', text: [email] },
  { section: 'account', label: 'Storage', text: [] },
  { section: 'account', label: 'Sign out', text: [] },
  { section: 'account', label: 'Signed in on', text: ['End every other session'] },
  { section: 'account', label: 'Delete account', text: [] },
]
export function places(): Place[] {
  const all: Place[] = [
    ...(account.user ? ownPlaces(account.user.email) : []),
    ...(account.user || account.unreached ? [] : [{ section: 'account' as const, label: 'Sign in', text: [] }]),
    { section: 'appearance', label: 'Themes', text: ['Browse', 'Install'] },
    { section: 'general', label: 'Open source licences', text: ['license', 'credits', 'copyright', 'about', 'legal'] },
  ]
  if (isDesktop) all.push({ section: 'browser', label: 'Default browser', text: ['Make default'] })
  for (const part of settingsPartsIn()) {
    if (!part.shown()) continue
    for (const place of part.places?.() ?? []) {
      all.push({ section: part.section, label: place.label, text: [...place.text] })
    }
  }
  if (__AI__ && account.user) {
    all.push({
      section: 'ai',
      label: 'LLM access',
      text: ['MCP', 'Claude', 'ChatGPT', 'token', 'Connect', 'Create a token'],
    })
  }
  const shown = new Set(sections().map((one) => one.id))
  return all.filter((place) => shown.has(place.section))
}
