import { describe, expect, test } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { prompt } from './prompt.svelte'

describe('asks that come while another is open', () => {
  test('wait their turn and are answered one by one, none dropped', async () => {
    const first = prompt.choose('app', { title: 'First.pdf', options: [{ id: 'all', label: 'All' }] })
    const second = prompt.choose('app', { title: 'Second.pdf', options: [{ id: 'one', label: 'One' }] })
    const third = prompt.confirm('app', { title: 'Third' })
    expect(prompt.title).toBe('First.pdf')
    prompt.pick('all')
    expect(await first).toBe('all')
    await settle()
    expect(prompt.open).toBe(true)
    expect(prompt.title).toBe('Second.pdf')
    prompt.dismiss()
    expect(await second).toBeNull()
    await settle()
    expect(prompt.title).toBe('Third')
    prompt.submit()
    expect(await third).toBe(true)
    await settle()
    expect(prompt.open).toBe(false)
  })
  test('a ticking choice shows its own tick, not the one of the ask before it', async () => {
    const plain = prompt.choose('app', { title: 'Plain', options: [{ id: 'a', label: 'A' }] })
    const ticking = prompt.chooseTicking('app', {
      title: 'Ticking',
      options: [{ id: 'b', label: 'B' }],
      tick: 'Remember',
    })
    expect(prompt.tick).toBe('')
    prompt.pick('a')
    await plain
    await settle()
    expect(prompt.tick).toBe('Remember')
    prompt.ticked = true
    prompt.value = 'typed, not chosen'
    prompt.submit()
    prompt.pick('b')
    expect(await ticking).toEqual({ id: 'b', ticked: true })
  })
  test('a ticking confirm says whether it was ticked, and nothing when it is dismissed', async () => {
    const asked = () => prompt.confirmTicking('app', { title: 'Delete 2 files?', tick: "Don't ask again" })
    const first = asked()
    expect(prompt.mode).toBe('confirm')
    expect(prompt.tick).toBe("Don't ask again")
    prompt.ticked = true
    prompt.submit()
    expect(await first).toEqual({ ticked: true })
    const second = asked()
    expect(prompt.ticked).toBe(false)
    prompt.submit()
    expect(await second).toEqual({ ticked: false })
    const third = asked()
    prompt.ticked = true
    prompt.dismiss()
    expect(await third).toBeNull()
  })
})
test('a name in a question never changes how the words around it are read', () => {
  prompt.dismissAll()
  void prompt.confirm('names', { title: 'Delete \u202Efdp.Plan?', detail: '\u2067Plan goes to Recently deleted.' })
  expect([prompt.title, prompt.detail]).toEqual(['Delete fdp.Plan?', 'Plan goes to Recently deleted.'])
  prompt.dismissAll()
})
