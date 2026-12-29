import type { Allowance } from './types'

const GB = 1_000_000_000
const HOUR = 3600
export const FREE: Allowance = {
  awakeS: 20 * HOUR,
  cpuS: 10 * HOUR,
  homeBytes: 5 * GB,
  egressBytes: 20 * GB,
}
export const ALLOWANCE: Allowance = {
  ...FREE,
  awakeS: Number.MAX_SAFE_INTEGER,
  cpuS: Number.MAX_SAFE_INTEGER,
}
export interface Usage {
  awakeS: number
  cpuS: number
  memGibS: number
  diskGbS: number
  egressBytes: number
}
export const NONE: Usage = { awakeS: 0, cpuS: 0, memGibS: 0, diskGbS: 0, egressBytes: 0 }
const PRICES = {
  vcpuS: 0.072 / HOUR,
  memGibS: 0.009 / HOUR,
  diskGbS: 0.18 / (30 * 24 * HOUR),
  egressGb: 0.025,
  objectGbS: 12.5 / 1_000_000,
  objectGb: 0.128,
} as const
export const spend = (usage: Usage): number =>
  usage.cpuS * PRICES.vcpuS +
  usage.memGibS * PRICES.memGibS +
  usage.diskGbS * PRICES.diskGbS +
  (usage.egressBytes / GB) * PRICES.egressGb +
  usage.awakeS * PRICES.objectGb * PRICES.objectGbS
export const usedOf = (usage: Usage, homeBytes: number): Allowance => ({
  awakeS: usage.awakeS,
  cpuS: usage.cpuS,
  homeBytes,
  egressBytes: usage.egressBytes,
})
export function shares(used: Allowance, limit: Allowance): Allowance {
  const share = (one: number, of: number) => (of > 0 ? Math.min(1, Math.max(0, one / of)) : 1)
  return {
    awakeS: share(used.awakeS, limit.awakeS),
    cpuS: share(used.cpuS, limit.cpuS),
    homeBytes: share(used.homeBytes, limit.homeBytes),
    egressBytes: share(used.egressBytes, limit.egressBytes),
  }
}
const NEAR = 0.8
export const near = (used: Allowance, limit: Allowance): boolean => shares(used, limit).awakeS >= NEAR
export function monthOf(at: number): string {
  const date = new Date(at)
  return `${String(date.getUTCFullYear())}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}
export function resetAt(at: number): number {
  const date = new Date(at)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)
}
