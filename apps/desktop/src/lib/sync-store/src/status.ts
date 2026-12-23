export type Status = 'off' | 'idle' | 'syncing' | 'error' | 'offline'
export interface Light {
  status: Status
  lastError: string | null
  lastSyncedAt: number | null
}
