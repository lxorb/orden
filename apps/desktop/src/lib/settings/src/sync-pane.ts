import { account } from '../../accounts/src/api'
import { DEFAULTS, KEEP_MONTH, KEEP_YEAR, modes } from '../../modes/src/api'
import { sync } from '../../sync-store/src/api'
import { asking, syncTrouble } from '../../sync-client/src/api'
import { when } from '../../ui-controls/src/api'
import { workspace } from '../../workspace/src/api'
import type { Group, Pane } from './fields'

function lastSynced(): string {
  if (sync.status === 'syncing') return 'Now'
  return sync.lastSyncedAt ? when(sync.lastSyncedAt, 'short') : 'Not yet'
}
function standing(): string {
  if (workspace.saveTrouble !== null) return workspace.saveTrouble
  if (sync.status === 'error') return `Not syncing: ${sync.lastError ?? 'sync stopped'}.`
  if (sync.status === 'offline') return 'Offline. Changes wait on this device until it is back online.'
  if (sync.status === 'off') return 'Sync is off on this device.'
  if (syncTrouble.last) return `${syncTrouble.last}.`
  const count = workspace.spaces.length
  return count === 1 ? '1 space syncs to your account.' : `${count} spaces sync to your account.`
}
function statusGroup(): Group {
  return {
    title: '',
    caption: { text: standing() },
    fields: [
      {
        kind: 'value',
        label: 'Last synced',
        words: ['status', 'sync now', 'offline', 'spaces'],
        get: lastSynced,
        does: 'Sync now',
        button: true,
        press: () => sync.nudge(),
      },
    ],
  }
}
function twiceGroup(): Group[] {
  if (asking.engine) return []
  return [
    {
      title: 'When a note changed on two devices',
      fields: [
        {
          kind: 'select',
          label: 'On two devices',
          hint: 'What happens when one note was changed on two devices before they synced.',
          words: ['conflict', 'conflicts', 'both', 'newest'],
          options: [
            { value: 'both', label: 'Keep both copies' },
            { value: 'newest', label: 'Let the newest win' },
            { value: 'ask', label: 'Ask me each time' },
          ],
          get: () => modes.conflicts,
          set: (value) => modes.set('conflicts', value),
        },
      ],
    },
  ]
}
function versionsGroup(): Group {
  return {
    title: 'Version history',
    fields: [
      {
        kind: 'select',
        key: 'sync.keepVersions',
        label: 'Keep versions on the account for',
        hint: 'How long your account keeps earlier versions of each note.',
        words: ['history', 'backup', 'sync', 'account', 'month', 'year'],
        options: [
          { value: String(KEEP_MONTH), label: 'A month' },
          { value: String(KEEP_YEAR), label: 'A year' },
        ],
        initial: String(DEFAULTS.keepVersions),
        get: () => String(modes.keepVersions),
        set: (value) => modes.set('keepVersions', Number(value)),
      },
    ],
  }
}
export function syncPane(): Pane {
  return {
    id: 'sync',
    label: 'Sync',
    groups: account.user ? [statusGroup(), ...twiceGroup(), versionsGroup()] : [],
  }
}
