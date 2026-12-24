import { door } from '@orden/markdown/door'
import type { Wires } from '../../crate/src/api'
import type { Hear } from '../../windows/src/api'
import { invoke, isDesktop } from '../../platform/src/api'

export type { FormKind, Role as FieldRole } from '../../crate/src/api'
export type PassForms = Wires['orden://pass-forms']
export type PassForm = PassForms['forms'][number]
export type PassMark = Wires['orden://pass-mark']
export type PassSubmitted = Wires['orden://pass-submitted']
export type PassFrame = Omit<PassForms, 'forms'>
export interface FillTarget {
  tab: string
  frame: string
  origin: string
  form: string
}
type Unlisten = () => void
const ownWindow = door(() => import('../../windows/src/api'))
const hear: Hear = async (wire, then) => (isDesktop ? (await ownWindow()).hearHere(wire, then) : () => undefined)
export const onForms = (then: (said: PassForms) => void): Promise<Unlisten> => hear('orden://pass-forms', then)
export const onMark = (then: (said: PassMark) => void): Promise<Unlisten> => hear('orden://pass-mark', then)
export const onSubmitted = (then: (said: PassSubmitted) => void): Promise<Unlisten> =>
  hear('orden://pass-submitted', then)
export function fill(target: FillTarget, values: Record<string, string>, submit: boolean): Promise<boolean> {
  return invoke('web_pass_fill', { ...target, values, submit })
}
