import { expect, test } from 'vitest'
import { Told } from './told'

test('a file found deleted goes, though its folder was asked about since and says nothing of it', () => {
  const told = new Told('/w')
  told.say({ files: ['Sup/a.png', 'Sup/b.png'] })
  const whole = told.ask('')
  const folder = told.ask('Sup')
  folder({ files: ['Sup/a.png'], away: [] })
  whole({ gone: ['Sup/a.png', 'Sup/b.png'] })
  expect(told.files.list()).toEqual(['Sup/a.png'])
})
