/**
 * The `infoRuleBlock` card's geometry. A leaf with no imports: the built-in defs
 * (`builtinComponents.ts`) read it, and their import closure has to stay inside this package's own
 * sources — the current-games harness reads a published engine's built-ins from a bare checkout of
 * its commit, with nothing installed (`scripts/current-games/lib/builtins.mjs`).
 */

/** The card's width: the seeded rules column. */
export const INFO_RULE_BLOCK_WIDTH = 960;
/** The rules block's design height — its stride until a measured column has drawn it. */
export const INFO_RULE_BLOCK_HEIGHT = 90;
/** A `medium` picture's box; the card's authored pose draws it on the left at this size. */
export const INFO_RULE_ICON_SIZE = 96;
/** The gap between the picture and the text, beside it or under it. */
export const INFO_RULE_PICTURE_GAP = 40;
export const INFO_RULE_HEADING_SIZE = 34;
export const INFO_RULE_BODY_SIZE = 26;
/** The authored text column's left edge and width: right of a medium picture. */
export const INFO_RULE_TEXT_X = INFO_RULE_ICON_SIZE + INFO_RULE_PICTURE_GAP;
export const INFO_RULE_TEXT_WIDTH = INFO_RULE_BLOCK_WIDTH - INFO_RULE_TEXT_X;
