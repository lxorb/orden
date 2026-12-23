import { type heldDatabase, whole } from './held-database'

export async function within<Result>(
  held: Pick<ReturnType<typeof heldDatabase>, 'transaction'>,
  stores: string | readonly string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => { readonly result: Result },
): Promise<Result> {
  const tx = await held.transaction(stores, mode, { durability: 'strict' })
  return (await whole(tx, () => run(tx))).result
}
