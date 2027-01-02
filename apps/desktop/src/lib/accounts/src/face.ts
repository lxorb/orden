export interface Avatar {
  s: string
  l: string
}
export type Presence = 'active' | 'away' | 'offline'
export interface Face {
  name: string
  avatar?: Avatar | null
  key?: string
}
