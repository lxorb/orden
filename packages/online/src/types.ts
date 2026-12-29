export type MachineState = 'asleep' | 'starting' | 'awake' | 'stopping'
export type Typing = 'owner' | 'writers'
export interface Term {
  v: 1
  machine: string
  session: string
  icon?: string
  iconColor?: string
}
export interface Disk {
  used: number
  total: number
}
export interface Activity {
  at: number
  output: number
  cpu: number
  net: number
  homeBytes: number
  disk?: Disk
}
export interface Allowance {
  awakeS: number
  cpuS: number
  homeBytes: number
  egressBytes: number
}
export type SleepReason = 'idle' | 'allowance' | 'budget' | 'off'
export interface Typed {
  who: string
  at: number
  cols: number
  rows: number
}
export type SpaceRole = 'read' | 'write' | 'owner'
export interface MachineHost {
  start(id: string, env: Record<string, string>): Promise<void>
  link(id: string): Promise<WebSocket>
  reboot(id: string): Promise<void>
  remove(id: string): Promise<void>
}
