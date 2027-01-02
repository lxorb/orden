import { buildGraph, type NoteGraph } from '../../graph/src/api'
import { links } from './links.svelte'

export class SpaceGraph {
  constructor(private readonly index: typeof links) {}
  private readonly ofNotes = $derived.by(() => this.built(false))
  private readonly withFiles = $derived.by(() => this.built(true))
  of(attachments: boolean): NoteGraph {
    return attachments ? this.withFiles : this.ofNotes
  }
  private built(attachments: boolean): NoteGraph {
    return buildGraph(this.index.seen, (from, link) => this.index.resolveFrom(from, link), { attachments })
  }
}
export const spaceGraph = new SpaceGraph(links)
