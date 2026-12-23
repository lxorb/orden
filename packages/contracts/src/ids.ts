declare const brand: unique symbol
export type Branded<Raw, Name extends string> = Raw & { readonly [brand]: Name }
