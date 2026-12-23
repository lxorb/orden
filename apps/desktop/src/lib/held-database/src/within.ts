import type { heldDatabase } from './held-database'

export async function within<Result>(
  held: Pick<ReturnType<typeof heldDatabase>, 'transaction'>,
  stores: string | readonly string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => { readonly result: Result },
): Promise<Result> {
  const tx = await held.transaction(stores, mode, { durability: 'strict' })
  return new Promise((resolve, reject) => {
    const asked = run(tx)
    tx.oncomplete = () => resolve(asked.result)
    tx.onabort = () => reject(tx.error ?? new Error(`${tx.db.name} took the change back`))
  })
}
