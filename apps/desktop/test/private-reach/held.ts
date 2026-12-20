export class Held {
  shown = 1
  private kept = 2
  protected guarded = 3
  #own = 4
  constructor(private readonly given = 5) {}
  show(): number {
    return this.shown + this.hide() + this.guarded + this.#own + this.given
  }
  private hide(): number {
    return this.kept
  }
}
