import { expect, test } from 'vitest'
import { linkUrl, newLinkId } from '../src/api'
import { linkIdOf } from '../src/link-page'
import { base64url, linkKeyIn, unbase64url } from '../src/link-seal'

const newKey = () => crypto.getRandomValues(new Uint8Array(32))
test('a secure link keeps its key after the #, so the server never sees it, and gives id and key back', () => {
  const key = newKey()
  const id = newLinkId()
  expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/)
  const url = new URL(linkUrl('https://orden.so/', id, key))
  expect(url.pathname).toBe(`/pass-link/${id}`)
  expect(url.search).toBe('')
  expect(linkIdOf(url.pathname)).toBe(id)
  expect(linkKeyIn(url.hash)).toEqual(key)
})
test('an address with a short id, or a key that is not 32 bytes of base64url, is no secure link', () => {
  expect(linkKeyIn(`#${base64url(new Uint8Array(16))}`)).toBe(null)
  expect(linkKeyIn('#not+base64/')).toBe(null)
  expect(unbase64url('A')).toBe(null)
  expect(linkIdOf('/pass-link/short')).toBe(null)
  expect(linkIdOf('/elsewhere/AAAAAAAAAAAAAAAAAAAAAA')).toBe(null)
  const bytes = Uint8Array.from({ length: 256 }, (_, at) => at)
  expect(unbase64url(base64url(bytes))).toEqual(bytes)
})
