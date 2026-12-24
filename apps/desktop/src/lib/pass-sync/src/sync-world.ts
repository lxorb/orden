import type { Invite } from '@orden/pass/wire'
import type { TrustProblem } from './trust-problem'
import type { WorldFiles } from './file-sync'
import type { Done } from './local'
import type { Held, HeldVaults } from './rows'
import type { PassApi } from './sync'
import type { DeviceRows } from './synced'

export interface SyncWorld {
  api: PassApi
  rows: DeviceRows
  account: string
  email: string
  exclusive<T>(run: (held: HeldVaults | null) => Promise<Done<T>>): Promise<T>
  whole<T>(run: (held: Held | null) => Promise<Done<T>>): Promise<T>
  invited(invites: Invite[]): void
  distrusted?: (problem: TrustProblem) => void
  files?: () => Promise<WorldFiles>
  defaultVault?: () => string | null
}
export interface Exchange extends SyncWorld {
  gone: Map<string, number>
}
