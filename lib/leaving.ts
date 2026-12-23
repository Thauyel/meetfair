/**
 * Writing the address while a navigation is under way cancels it. The header announces a language change here, and
 * delayed address updates hold back until a page has arrived again.
 */
let leaving = false;
export const startLeaving = () => void (leaving = true);
export const arrived = () => void (leaving = false);
export const isLeaving = () => leaving;
