---
family: pack
---
# Pack family pack

This run re-themes a pack-opening game: a shelf of price tiers of sealed packs, an opening the
player performs, a card revealed on a rarity ladder, and won packs that open in turn. It is a
real-money game: the game server decides every opening and owns the card faces. What follows is
what the pack family adds to your definition. Where it is more specific than your definition, it
wins.

## Locked items

The whole Game Config is locked, and with it:
- the shelf: every tier's id, name and price;
- the rarity ladder: its steps, their ids and their order;
- the currency and the locale;
- the demo rewards and demo chances;
- the card faces, which are the game server's and are never made here.

A mockup element that depends on one of these is Left out, naming the item: for example a tier the
shelf does not hold, a price a tier does not have, or a rarity the ladder does not have.

## Mockup screen tags

The owner tags each mockup with the screen it shows:
- **Shelf**: the carousel of packs, the tier chips and the buy button.
- **Opening**: the pack in the middle, being opened.
- **Card reveal**: the card out of the pack, back or face.
- **Rewards**: the card with its value and its won packs.
- **Collection**: the drawer of cards and unopened packs.

## Region batch order

Plan region batches in this order unless the owner reorders: Pack wrappers, Mystery pack, Card
back, Page colours.

A wrapper is the whole front of the pack, 300:528. The pillow, the crinkle and the shine are drawn
by the game: make flat art, with nothing baked in that the foil would double.

## QA books and screens

A pack game is played on its demo scenarios, not books. No current-games screen script covers the
pack family yet; report the shelf at load, an opening to its card, a won mystery pack showing its
tier, and the collection.

## Never

- Edit a math contract: Game Config, a tier's price, the rarity ladder, the demo rewards or the
  demo chances.
- Make or change a card face: they come from the game server.
- Use Symbols, Win Text, Scene Editor or Flow: the pack family has none.
