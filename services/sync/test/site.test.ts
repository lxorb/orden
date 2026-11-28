import { describe, expect, test } from 'vitest'
import { frontOf } from '../src/sync-server/src/site/front'

describe('what a note says about its page', () => {
  test('a comment closed in a value goes no further than the note', () => {
    expect(frontOf('---\ntitle: Launch %% secret price 5 %%\n---\nWords\n')?.title).toBe('Launch')
    expect(frontOf('---\ntitle: Launch\n%%\ndescription: secret\n%%\n---\nWords\n')?.description).toBeUndefined()
  })
  test('a comment sign in a value leaves the block and the note under it', () => {
    const front = frontOf('---\nnote: 50%% off\ntitle: Plan\ndescription: <!-- x\n---\nWords\n')
    expect(front?.title).toBe('Plan')
    expect(frontOf('---\ntitle: Plan\n---\nWords %%to me\n# Not it\n')?.title).toBe('Plan')
  })
  test('reads the keys Obsidian Publish writes', () => {
    const front = frontOf(
      [
        '---',
        'publish: true',
        'permalink: notes/the-plan',
        'aliases:',
        '  - old-plan',
        '  - The Older Plan',
        'description: What we decided in March.',
        'image: cover.png',
        'date: 2026-03-04',
        '---',
        '',
        '# The plan',
        '',
        'We decided to ship it.',
      ].join('\n'),
    )
    expect(front).toEqual({
      publish: true,
      permalink: 'notes/the-plan',
      aliases: ['old-plan', 'the-older-plan'],
      description: 'What we decided in March.',
      image: 'cover.png',
      date: '2026-03-04',
      heading: 'The plan',
      summary: 'We decided to ship it.',
    })
  })
  test('takes `cover` for the same picture, since half the themes write that', () => {
    expect(frontOf('---\ncover: shot.png\n---\n')?.image).toBe('shot.png')
  })
  test('says nothing about a note that says nothing', () => {
    expect(frontOf('Just some words.\n')).toEqual({ summary: 'Just some words.' })
  })
  test('reads a word it does not understand as silence', () => {
    expect(frontOf('---\npublish: maybe\n---\n')?.publish).toBeUndefined()
  })
  test('takes the first prose for a summary, not the heading or the fence', () => {
    const front = frontOf('# Title\n\n```js\nconst a = 1\n```\n\nThe actual sentence.\n')
    expect(front?.summary).toBe('The actual sentence.')
    expect(front?.heading).toBe('Title')
  })
  test('and strips the marks out of it', () => {
    expect(frontOf('A **bold** [link](x) and [[a note|that note]].\n')?.summary).toBe('A bold link and that note.')
  })
})
