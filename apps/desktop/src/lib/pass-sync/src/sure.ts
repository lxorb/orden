import { prompt } from '../../ui-kit/src/api'
import { pass } from './store.svelte'

type Asked = Omit<Parameters<typeof prompt.confirm>[0], 'until'>
export function sure(asked: Asked): Promise<boolean> {
  return prompt.confirm({ until: pass.opened, danger: true, ...asked })
}
