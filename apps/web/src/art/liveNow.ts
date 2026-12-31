/**
 * The live 3D item on screen, for code that mustn't load 3D itself. `rest` stops it where it is: the
 * next opening is about to start, and a weak phone can't draw both.
 */
export const liveNow: { rest: (() => void) | null } = { rest: null };
