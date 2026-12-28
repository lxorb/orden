import '../../sync-ports'
import { describe, expect, test } from 'vitest'
import { eachDue } from './rounds'
import { Refused } from './transport'

describe('eachDue', () => {
  test('a space that throws leaves the others their turn, is said after, and stays due with one that is not done', async () => {
    const ran: string[] = []
    const due = new Set(['a', 'b', 'c'])
    await expect(
      eachDue(
        due,
        () => true,
        (id) => {
          ran.push(id)
          return id === 'a' ? Promise.reject(new Error('a stopped')) : Promise.resolve(id !== 'b')
        },
      ),
    ).rejects.toThrow('a stopped')
    expect(ran).toEqual(['a', 'b', 'c'])
    expect([...due]).toEqual(['a', 'b'])
  })
  test('a space the account no longer holds is handed back to be let go, not said as a failure (#2348)', async () => {
    const ran: string[] = []
    const gone: string[] = []
    const due = new Set(['a', 'b'])
    await eachDue(
      due,
      () => true,
      (id) => {
        ran.push(id)
        return id === 'a' ? Promise.reject(new Refused(404, 'no such space')) : Promise.resolve(true)
      },
      (id) => gone.push(id),
    )
    expect(ran).toEqual(['a', 'b'])
    expect(gone).toEqual(['a'])
    expect(due.size).toBe(0)
  })
  test('a session that ended stops at once', async () => {
    const ran: string[] = []
    const due = new Set(['a', 'b'])
    await expect(
      eachDue(
        due,
        () => true,
        (id) => {
          ran.push(id)
          return Promise.reject(new Refused(401, 'signed out'))
        },
      ),
    ).rejects.toMatchObject({ status: 401 })
    expect(ran).toEqual(['a'])
    expect([...due].sort()).toEqual(['a', 'b'])
  })
})
