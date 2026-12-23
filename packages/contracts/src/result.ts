export type ErrorKind =
  'invalid' | 'missing' | 'refused' | 'conflict' | 'unreachable' | 'timeout' | 'too-large' | 'unsupported' | 'failed'
export interface OrdenError {
  readonly kind: ErrorKind
  readonly message: string
  readonly module: string
}
export type Result<Value, Failure = OrdenError> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly error: Failure }
export function ok<Value>(value: Value): Result<Value, never> {
  return { ok: true, value }
}
export const err = <Failure>(error: Failure): Result<never, Failure> => ({ ok: false, error })
export const failure = (module: string, kind: ErrorKind, message: string): OrdenError => ({ kind, message, module })
