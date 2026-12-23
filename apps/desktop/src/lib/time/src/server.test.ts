import { afterEach, describe, expect, test, vi } from 'vitest'
import { accountServer } from './server'

afterEach(() => vi.unstubAllGlobals())
function answering(status: number, body: string, type = 'text/html') {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(body, { status, headers: { 'content-type': type } })))
}
const CHANGE = [{ kind: 'span', id: 'a', value: { start: 1 } }]
describe('an account that keeps no time records yet', () => {
  test('is heard in the app’s own page answering in place of the route', async () => {
    answering(200, '<!doctype html><title>Orden</title>')
    const server = accountServer('token' as never)
    expect(await server.pull(0)).toBeNull()
    expect(await server.push(CHANGE)).toBeNull()
  })
  test('is heard in a route that is not there', async () => {
    answering(404, 'Not found', 'text/plain')
    const server = accountServer('token' as never)
    expect(await server.pull(0)).toBeNull()
    expect(await server.push(CHANGE)).toBeNull()
  })
  test('is not a server that failed, which is tried again later', async () => {
    answering(503, '{"error":"busy"}', 'application/json')
    const server = accountServer('token' as never)
    await expect(server.pull(0)).rejects.toThrow()
    await expect(server.push(CHANGE)).rejects.toThrow()
  })
  test('is not one that keeps them', async () => {
    answering(200, '{"cursor":3}', 'application/json')
    expect(await accountServer('token' as never).push(CHANGE)).toEqual({ cursor: 3, entries: [], more: false })
  })
  test('is told which record stands in place of a change it turned away', async () => {
    const entries = [{ kind: 'span', id: 'a', value: { start: 2 }, seq: 2, at: 9 }]
    answering(200, JSON.stringify({ cursor: 3, entries }), 'application/json')
    expect((await accountServer('token' as never).push(CHANGE))?.entries).toEqual(entries)
  })
})
