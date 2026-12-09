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

/**
 * An `image` picture's box, as a share per picture size: of the rules list's height (how tall the
 * picture may be, above or beside its text) and, beside the text, of the rules column's width
 * (above it the box is the whole column). The file is fitted inside and never drawn larger than
 * itself. One table for the coded rules page and this card.
 */
export const INFO_IMAGE_BOX_SHARE: Record<'small' | 'medium' | 'large', number> = {
	small: 0.2,
	medium: 0.3,
	large: 0.45,
};
/** The list height the card measures an image against — it cannot see the list it is stacked in:
 *  the seeded rules list on the desktop layout, rounded up. */
export const INFO_RULE_IMAGE_VIEW = 640;
