import { describe, expect, it } from 'vitest'
import { fillOf, passOf, pointerOf, secure, selectOf, swipeOf } from '../src/page-parts'

const place = { frame: '4-1', origin: 'https://a.test', url: 'https://a.test/in', top: true }
describe('what the page scripts tell, read as the CEF build reads it', () => {
  it("tells a page's forms with where they are", () => {
    const words = JSON.stringify({
      doc: 'abc123',
      kind: 'forms',
      forms: [{ form: 'f1', kind: 'login', fields: [{ field: 'p1', role: 'password', visible: true }] }],
    })
    expect(passOf(words, place)).toEqual({
      event: 'orden://pass-forms',
      doc: 'abc123',
      said: {
        ...place,
        secure: true,
        forms: [{ form: 'f1', kind: 'login', fields: [{ field: 'p1', role: 'password', visible: true }] }],
      },
    })
  })
  it('tells a mark pressed and a form sent in their own shapes', () => {
    expect(passOf('{"kind":"mark","form":"f1","field":"u1"}', place)?.said).toMatchObject({ form: 'f1', field: 'u1' })
    expect(
      passOf('{"kind":"submitted","form":"f1","formKind":"login","username":"me","password":"pw"}', place),
    ).toMatchObject({
      event: 'orden://pass-submitted',
      said: { kind: 'login', username: 'me', password: 'pw', newPassword: null },
    })
  })
  it('drops what is not a message of the script', () => {
    for (const words of [
      '',
      'null',
      '[]',
      '{"kind":"mark","form":"f 1","field":"u1"}',
      '{"kind":"forms","forms":[{"form":"f1","kind":"bank","fields":[]}]}',
      '{"kind":"forms","forms":[{"form":"f1","kind":"login","fields":[{"field":"a","role":"pin"}]}]}',
      `{"kind":"submitted","form":"f1","formKind":"login","password":"${'x'.repeat(5000)}"}`,
      'x'.repeat(70_000),
    ])
      expect(passOf(words, place)).toBeNull()
  })
  it('fills only a page that is https or on this machine', () => {
    expect(secure('https://a.test')).toBe(true)
    expect(secure('http://127.0.0.1:8080')).toBe(true)
    expect(secure('http://localhost')).toBe(true)
    expect(secure('http://a.test')).toBe(false)
    expect(secure('file:///x')).toBe(false)
    const asked = { frame: '4-1', origin: 'https://a.test', form: 'f1', values: { u1: 'me' }, submit: true }
    expect(fillOf(asked)).toEqual({ form: 'f1', origin: 'https://a.test', values: { u1: 'me' }, submit: true })
    expect(() => fillOf({ ...asked, origin: 'http://a.test' })).toThrow(/https/)
    expect(() => fillOf({ ...asked, values: { 'u 1': 'me' } })).toThrow(/fields/)
    expect(() => fillOf({ ...asked, frame: '' })).toThrow(/form/)
  })
  it('reads swipes, the pointer and a select the way the CEF build does', () => {
    expect(swipeOf('{"k":"w","dx":-40,"dy":2,"t":10,"l":false,"r":true}')).toEqual({
      kind: 'wheel',
      dx: -40,
      dy: 2,
      at: 10,
      left: false,
      right: true,
    })
    expect(swipeOf('{"k":"e","t":12}')).toMatchObject({ kind: 'lift', at: 12 })
    expect(swipeOf('{"k":"w","dx":1e9,"dy":0,"t":1,"l":false,"r":false}')).toBeNull()
    expect(pointerOf('{"x":0.001,"y":0.5}')).toEqual({ x: 0.001, y: 0.5 })
    expect(pointerOf('{"x":-0.1,"y":0}')).toBeNull()
    const select = {
      id: 3,
      x: 1,
      y: 2,
      width: 30,
      height: 20,
      selected: 0,
      options: [{ index: 0, label: 'One', disabled: false, group: null }],
    }
    expect(selectOf(JSON.stringify(select), 1.25)).toEqual({ zoom: 1.25, ...select })
    expect(selectOf(JSON.stringify({ ...select, options: [{ index: -1 }] }), 1)).toBeNull()
  })
})
