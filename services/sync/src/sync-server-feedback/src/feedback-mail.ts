import { type Env, fixedMessage, mailCeilings, mailer, mailNotSent, within } from '../../sync-server/src/api'
import { atLeastVersion } from '../../sync-server-engine/src/api'
import { issueOf, read } from './feedback-issues'

const FIRST_TO_PROMISE = '0.23.5'
const TOLD = 'feedback-told'
const TEN_YEARS = 10 * 365 * 24 * 60 * 60 * 1000
interface Release {
  tag_name: string
  html_url: string
  created_at: string
}
export async function tellReporters(env: Env): Promise<void> {
  const release = await read<Release>(env, () => '/repos/lxorb/orden/releases/latest')
  if (!release) return
  const { results } = await env.DB.prepare(
    `select f.user_id || ':' || f.id as told, f.issue_number, f.text, f.version, u.email
       from feedback f join users u on u.id = f.user_id
      where f.issue_number is not null
        and not exists (select 1 from limits where scope = ? and key = f.user_id || ':' || f.id)`,
  )
    .bind(TOLD)
    .all<{ told: string; issue_number: number; text: string; version: string; email: string }>()
  for (const report of results) {
    if (!atLeastVersion(report.version, FIRST_TO_PROMISE)) continue
    const issue = await issueOf(env, report.issue_number)
    if (issue?.state_reason !== 'completed' || !issue.closed_at) continue
    if (Date.parse(issue.closed_at) >= Date.parse(release.created_at)) continue
    if (await mailCeilings(env, report.email, null)) continue
    if (!(await within(env, TOLD, report.told, 1, TEN_YEARS))) continue
    const message = fixedMessage(report.text, release.tag_name.replace(/^v/, ''), release.html_url)
    if (!(await mailer(env).send(report.email, message.subject, message))) await mailNotSent(env, report.email)
  }
}
