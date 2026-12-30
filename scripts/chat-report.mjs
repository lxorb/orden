#!/usr/bin/env node
import { createInterface } from 'node:readline/promises'
import { version } from './app-version.mjs'

const API = (process.env.ORDEN_API || 'https://orden.so').replace(/\/$/, '')
async function ask(path, token, body) {
  const response = await fetch(`${API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      'x-orden-app': version,
      'x-orden-device': 'chat-report',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.error ?? String(response.status))
  return json
}
async function signIn(email) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    await ask('/v1/auth/code', null, { email })
    const code = (await prompt.question(`code mailed to ${email}: `)).replace(/\s/g, '')
    return (await ask('/v1/auth/verify', null, { email, code })).token
  } finally {
    prompt.close()
  }
}
async function main() {
  const [id, flag, email] = process.argv.slice(2)
  if (!id || (flag && (flag !== '--sign-in' || !email))) {
    throw new Error('usage: chat-report.mjs <id> [--sign-in admin@email]')
  }
  const signedIn = flag ? await signIn(email) : null
  const token = signedIn ?? process.env.ORDEN_TOKEN
  if (!token) throw new Error('ORDEN_TOKEN is not set (or pass --sign-in)')
  try {
    const report = await ask(`/v2/admin/chat-reports/${encodeURIComponent(id)}`, token)
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } finally {
    if (signedIn) await ask('/v1/auth/signout', signedIn, {}).catch(() => undefined)
  }
}
main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
