const FOLDED = '[aria-expanded="false"], details:not([open]) > summary'

export const unfolds = ({ target }: Event): boolean => target instanceof Element && target.closest(FOLDED) !== null
