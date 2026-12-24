import { forget as forgetStored, Kept, type KeyFor } from '../../platform/src/api'
import { forget } from './favicons'
import { completion, suggested, type Completion } from './omnibox'
import { named, typedTo, unvisited, unvisitedSince, visited as arrived, visitsFrom } from './visits'
import { type Visit, visitKey } from '@orden/scan/visits'

export type Book = 'orden:web-visits' | KeyFor<'orden:web-visits'>
class Visited {
  private readonly books = new Map<Book, Kept<readonly Visit[]>>()
  private readonly counted = new Map<string, string>()
  private readonly watchers = new Set<(book: Book) => void>()
  watch(heard: (book: Book) => void): () => void {
    this.watchers.add(heard)
    return () => this.watchers.delete(heard)
  }
  private bookOf(book: Book): Kept<readonly Visit[]> {
    let kept = this.books.get(book)
    if (!kept) {
      kept = new Kept<readonly Visit[]>(book, visitsFrom)
      this.books.set(book, kept)
    }
    return kept
  }
  private rows(book: Book): readonly Visit[] {
    return this.bookOf(book).now
  }
  private write(book: Book, make: (rows: readonly Visit[]) => readonly Visit[]) {
    const before = this.rows(book)
    this.bookOf(book).change(make)
    if (this.rows(book) === before) return
    for (const heard of this.watchers) heard(book)
  }
  wake(book: Book) {
    this.rows(book)
  }
  saw(book: Book, tab: string, url: string, title: string) {
    const key = visitKey(url)
    if (key === null) return
    const now = Date.now()
    if (this.counted.get(tab) === key) {
      this.write(book, (rows) => named(rows, key, title))
      return
    }
    this.counted.set(tab, key)
    this.write(book, (rows) => arrived(rows, key, title, now))
  }
  typed(book: Book, url: string) {
    this.write(book, (rows) => typedTo(rows, url, Date.now()))
  }
  fold(from: Book, into: Book, folded: (into: readonly Visit[], from: readonly Visit[]) => readonly Visit[]) {
    const old = this.rows(from)
    this.write(into, (rows) => folded(rows, old))
    this.books.delete(from)
    forgetStored(from)
  }
  left(tab: string) {
    this.counted.delete(tab)
  }
  remove(book: Book, url: string) {
    this.write(book, (rows) => unvisited(rows, url))
    forget(url)
  }
  removeSince(book: Book, since: number): string[] {
    let gone: string[] = []
    this.write(book, (rows) => {
      const left = unvisitedSince(rows, since)
      gone = rows.filter((one) => !left.includes(one)).map((one) => one.url)
      return left
    })
    for (const url of gone) forget(url)
    return gone
  }
  titleOf(book: Book, url: string): string {
    const key = visitKey(url)
    return this.rows(book).find((one) => one.url === key)?.title ?? ''
  }
  complete(book: Book, typed: string): Completion | null {
    return completion(this.rows(book), typed, Date.now())
  }
  all(book: Book): readonly Visit[] {
    return this.rows(book)
  }
  suggest(book: Book, typed: string): Visit[] {
    return suggested(this.rows(book), typed, Date.now())
  }
}
export const visited = new Visited()
