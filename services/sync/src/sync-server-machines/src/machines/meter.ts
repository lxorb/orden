import { monthOf, NONE, type Usage, usedOf as asAllowance } from '@orden/online'
import type { Allowance } from '@orden/online'
import type { Env } from '../../../sync-server/src/api'

const USAGE = `awake_s as awakeS, cpu_s as cpuS, mem_gib_s as memGibS, disk_gb_s as diskGbS,
  egress_bytes as egressBytes`
export async function usedOf(env: Env, userId: string, at: number): Promise<Allowance> {
  const usage = await env.DB.prepare(`select ${USAGE} from machine_usage where user_id = ? and month = ?`)
    .bind(userId, monthOf(at))
    .first<Usage>()
  const home = await env.DB.prepare('select home_bytes from machines where user_id = ?')
    .bind(userId)
    .first<{ home_bytes: number }>()
  return asAllowance(usage ?? NONE, home?.home_bytes ?? 0)
}
export async function serviceMonth(env: Env, at: number): Promise<Usage> {
  const usage = await env.DB.prepare(
    `select coalesce(sum(awake_s), 0) as awakeS, coalesce(sum(cpu_s), 0) as cpuS,
            coalesce(sum(mem_gib_s), 0) as memGibS, coalesce(sum(disk_gb_s), 0) as diskGbS,
            coalesce(sum(egress_bytes), 0) as egressBytes
       from machine_usage where month = ?`,
  )
    .bind(monthOf(at))
    .first<Usage>()
  return usage ?? NONE
}
