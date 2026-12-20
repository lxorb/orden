import { spawnSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SIGNED } from './update-kinds.mjs'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const SIGNER = join(ROOT, 'scripts/signer/node_modules/@tauri-apps/cli/tauri.js')
const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex')

const lines = (base64) => Buffer.from(base64.trim(), 'base64').toString('utf8').trim().split('\n')

function publicKey(base64) {
  const raw = Buffer.from(lines(base64)[1], 'base64')
  return {
    id: raw.subarray(2, 10),
    key: createPublicKey({ key: Buffer.concat([ED25519_SPKI, raw.subarray(10)]), format: 'der', type: 'spki' }),
  }
}

export function checked(signature, file, version, pubkey) {
  const pub = publicKey(pubkey)
  const [, blob, trusted, global] = lines(signature)
  const raw = Buffer.from(blob, 'base64')
  const data = readFileSync(file)
  const signed = raw.subarray(0, 2).toString() === 'ED' ? createHash('blake2b512').update(data).digest() : data
  const comment = trusted.replace(/^trusted comment: /, '')
  const fields = new Set(comment.split('\t'))
  const wrong = [
    !raw.subarray(2, 10).equals(pub.id) && 'it is signed by another key',
    !verify(null, signed, pub.key, raw.subarray(10)) && 'its signature does not hold',
    !verify(null, Buffer.concat([raw.subarray(10), Buffer.from(comment)]), pub.key, Buffer.from(global, 'base64')) &&
      'its trusted comment is not the one signed',
    !fields.has(`file:${basename(file)}`) && `it names another file than ${basename(file)}`,
    !fields.has(`version:${version}`) && `it names another version than ${version}`,
  ].filter(Boolean)
  return wrong
}

export function updates(dir) {
  const sigs = []
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.sig')) sigs.push(path)
    }
  }
  const root = resolve(dir)
  walk(root)
  const files = sigs.map((sig) => sig.slice(0, -'.sig'.length))
  const linked = [...sigs, ...files].filter((path) => !lstatSync(path, { throwIfNoEntry: false })?.isFile())
  if (linked.length > 0) throw new Error(`not a plain file: ${linked.join(', ')}`)
  const strange = files.filter((file) => !SIGNED.some((kind) => file.endsWith(kind)))
  if (strange.length > 0) throw new Error(`not an update Orden ships: ${strange.join(', ')}`)
  const seen = new Map()
  for (const file of files) {
    const parts = relative(root, file).split(sep)
    const at = `${parts.length > 1 ? parts[0] : ''} ${SIGNED.find((kind) => file.endsWith(kind))}`
    if (seen.has(at)) throw new Error(`more than one update of a kind in one artifact: ${seen.get(at)}, ${file}`)
    seen.set(at, file)
  }
  return files
}

function main(mode, bundle, version) {
  const pubkey = JSON.parse(readFileSync(join(ROOT, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8')).plugins.updater
    .pubkey
  if (mode === 'sign' && !process.env.TAURI_SIGNING_PRIVATE_KEY) return 'no TAURI_SIGNING_PRIVATE_KEY to sign with'
  const files = updates(bundle)
  if (files.length === 0) return `${bundle} holds no update the build marked for signing`
  if (mode === 'sign' && !existsSync(SIGNER))
    return `no signer at ${SIGNER}: run npm ci --ignore-scripts in scripts/signer`
  let failed = false
  for (const file of files) {
    const signer = [SIGNER, 'signer', 'sign', '--app-version', version, file]
    const ran =
      mode !== 'sign' || spawnSync(process.execPath, signer, { stdio: ['ignore', 'ignore', 'inherit'] }).status === 0
    const wrong = ran ? checked(readFileSync(`${file}.sig`, 'utf8'), file, version, pubkey) : ['the signer failed']
    console.log(
      `${basename(file)}.sig: ${wrong.length === 0 ? 'signed with the key tauri.conf.json trusts' : wrong.join('; ')}`,
    )
    failed ||= wrong.length > 0
  }
  return failed ? 'a signature does not hold' : ''
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , mode, bundle, version] = process.argv
  if (!['sign', 'check'].includes(mode ?? '') || !bundle || !version) {
    console.error('usage: updater-sign.mjs sign|check <bundle-dir> <version>')
    process.exit(2)
  }
  let refused
  try {
    refused = main(mode, bundle, version)
  } catch (error) {
    refused = error instanceof Error ? error.message : String(error)
  }
  if (refused) {
    console.error(refused)
    process.exit(1)
  }
}
