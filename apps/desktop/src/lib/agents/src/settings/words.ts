import type { Category, Scope, SiteRule } from '../../../agent-protocol/src/api'
import { chatsOn, timeOn } from '../../../gates/src/api'
import type { Limit } from './grant'

export const SCOPE_GROUPS: readonly { name: string; scopes: readonly Scope[]; on?: () => boolean }[] = [
  { name: 'Notes', scopes: ['notes.read', 'notes.write'] },
  { name: 'Chats', scopes: ['chats.read', 'chats.write'], on: chatsOn },
  { name: 'Workspace', scopes: ['context', 'tree', 'workspace', 'workspace.focus'] },
  { name: 'Browser', scopes: ['browser', 'browser.network'] },
  { name: 'Your tabs', scopes: ['browser.reader', 'browser.storage'] },
  { name: 'Scripts', scopes: ['browser.script'] },
  { name: 'Settings', scopes: ['settings'] },
  { name: 'Terminal', scopes: ['terminal'] },
  { name: 'Files', scopes: ['files'] },
  { name: 'Programs', scopes: ['processes'] },
  { name: 'Web requests', scopes: ['network'] },
  { name: 'Clipboard', scopes: ['clipboard'] },
  { name: 'Questions', scopes: ['ask'] },
  { name: 'Editor', scopes: ['editor'] },
  { name: 'Time tracker', scopes: ['time'], on: timeOn },
  { name: 'Helpers', scopes: ['agents'] },
]
export const groupsOn = () => SCOPE_GROUPS.filter((one) => one.on?.() ?? true)
export const SCOPE_WORDS: Record<Scope, string> = {
  'notes.read': 'Read notes',
  'notes.write': 'Change notes',
  'chats.read': 'Read chats',
  'chats.write': 'Post in chats',
  context: 'See what you are looking at',
  tree: 'Move and rename files',
  workspace: 'Open tabs and Essentials',
  'workspace.focus': 'Bring a tab to the front',
  browser: 'Browse in tabs of its own',
  'browser.network': 'Read what pages load',
  'browser.reader': 'Act in your tabs',
  'browser.storage': 'Read your cookies',
  'browser.script': 'Run scripts in pages',
  settings: 'Change settings',
  terminal: 'Run commands',
  files: 'Read and change files anywhere on this computer',
  processes: 'Run programs on this computer',
  network: 'Send requests to any site, outside your tabs',
  clipboard: 'Read and change the clipboard',
  ask: 'Ask you a question or tell you something',
  editor: 'Select, mark and fold in your notes',
  time: 'Read and change your tracked time, activities and tracker settings',
  agents: 'Start helpers on your AI accounts',
}
export const CATEGORY_WORDS: Record<Category, string> = {
  paying: 'Paying',
  sending: 'Sending messages',
  publishing: 'Publishing and sharing',
  deleting: 'Deleting for good',
  signing_in: 'Signing in',
  settings: 'Changing settings',
  terminal: 'Commands not on its list',
  files: 'Files from outside your spaces',
  writing: 'Every change',
  trashing: 'Every change',
  unread: 'Every change',
  showing: 'Showing its tabs',
  takeover: 'Handing a tab to you',
  pairing: 'Connect',
  tools: 'Tools from MCP servers',
}
export const RULE_WORDS: Record<SiteRule, string> = {
  allow: 'Allowed',
  deny: 'Blocked',
  'agent-store': 'Without your logins',
}
export const LIMIT_WORDS: Record<Limit, string> = {
  tabs: 'Tabs',
  calls: 'Calls a minute',
  navigations: 'Pages a minute',
  memory: 'Browser memory limit',
}
export function limitValue(limit: Limit, value: number): string {
  if (limit !== 'memory') return String(value)
  return value === 0 ? 'Off' : `${String(Math.round((value / 1024) * 10) / 10)} GB`
}
