import { afterEach, describe, expect, test } from 'vitest'
import { dropTarget, targetFor } from './drop-target.svelte'

afterEach(() => {
  dropTarget.clear()
})
describe('what a row stands for when something is dropped on it', () => {
  test('a folder stands for itself', () => {
    expect(targetFor('/s/Work', true)).toBe('/s/Work')
  })
  test('a note stands for the folder it is about to become', () => {
    expect(targetFor('/s/Work/plan.md', false)).toBe('/s/Work/plan')
  })
  test('a PDF or a canvas stands for the folder it sits in', () => {
    expect(targetFor('/s/Work/paper.pdf', false)).toBe('/s/Work')
    expect(targetFor('/s/Work/Board.canvas', false)).toBe('/s/Work')
  })
  test('reads a path written with backslashes', () => {
    expect(targetFor('C:\\s\\Work\\plan.md', false)).toBe('C:\\s\\Work\\plan')
    expect(targetFor('C:\\s\\Work\\paper.pdf', false)).toBe('C:\\s\\Work')
  })
})
describe('the folder a drop would land in', () => {
  test('lights the one folder and no other', () => {
    dropTarget.over('/s/Work')
    expect(dropTarget.lit('/s/Work')).toBe(true)
    expect(dropTarget.lit('/s/Work/Notes')).toBe(false)
    expect(dropTarget.lit('/s')).toBe(false)
  })
  test('moves on to the next folder rather than lighting both', () => {
    dropTarget.over('/s/Work')
    dropTarget.over('/s/Notes')
    expect(dropTarget.lit('/s/Work')).toBe(false)
    expect(dropTarget.lit('/s/Notes')).toBe(true)
  })
  test('lights nothing for an empty answer', () => {
    dropTarget.over('')
    expect(dropTarget.lit('')).toBe(false)
  })
})
