import { Facet } from '@codemirror/state'

export const given = <T>(otherwise: T): Facet<T, T> =>
  Facet.define<T, T>({ combine: (values) => values[0] ?? otherwise })
