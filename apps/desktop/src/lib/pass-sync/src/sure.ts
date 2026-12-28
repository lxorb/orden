import { prompt } from '../../ui-kit/src/api'

type Asked = Parameters<typeof prompt.confirm>[1]
export function sure(asked: Asked): Promise<boolean> {
  return prompt.confirm('pass', { danger: true, ...asked })
}
