/**
 * Writing the address while a navigation is under way cancels it. The header sets this before it changes the
 * language, so a delayed address update does not undo that.
 */
export const navigation = { leaving: false };
