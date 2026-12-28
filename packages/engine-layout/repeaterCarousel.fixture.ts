// A carousel list's motion and the values it feeds its items (`src/lib/repeaterCarousel.ts`).
//
// Run: node --experimental-strip-types packages/engine-layout/repeaterCarousel.fixture.ts

import { CarouselMotion, carouselItemValues } from './src/lib/repeaterCarousel.ts';

// A throw exits non-zero without Node's types, which this package does not carry.
const ok = (held: boolean, label: string) => {
	if (!held) throw new Error(`FAIL  ${label}`);
};
const same = (actual: unknown, expected: unknown, label = 'the values match') => {
	const [got, want] = [JSON.stringify(actual), JSON.stringify(expected)];
	ok(got === want, `${label}: got ${got}, expected ${want}`);
};
const FRAME = 1 / 60;
const listOf = (count: number) => {
	const list = new CarouselMotion();
	list.resize(count);
	return list;
};
const settle = (list: CarouselMotion) => {
	let frames = 0;
	while (list.moving && frames < 600) {
		list.step(FRAME);
		frames++;
	}
	return frames;
};
/** Drag by `items` over `frames`, held still for `rest` frames before the release. */
const drag = (list: CarouselMotion, items: number, frames: number, rest = 0) => {
	list.grab();
	for (let i = 1; i <= frames; i++) {
		list.step(FRAME);
		list.drag((items * i) / frames);
	}
	for (let i = 0; i < rest; i++) list.step(FRAME);
	list.release();
};

same(carouselItemValues(2, 2), { fromCentre: 0, offCentre: 0 });
same(carouselItemValues(0, 0.5), { fromCentre: -0.5, offCentre: 0.5 });
same(carouselItemValues(3, 0), { fromCentre: 3, offCentre: 1 });

{
	const list = listOf(5);
	same(list.moving, false, 'a list at rest does not tick');
	list.goTo(3);
	same(list.centred, 3);
	ok(settle(list) < 90, 'it settles within a second and a half');
	same(list.position, 3, 'exactly on the item');
	list.goTo(99);
	same(list.centred, 4, 'never past the last');
	list.jumpTo(1);
	same([list.position, list.moving], [1, false], 'a jump is there at once');
}
{
	const list = listOf(5);
	drag(list, -0.4, 30, 20);
	settle(list);
	same(list.position, 0, 'a slow drag short of half an item goes back');
	drag(list, -0.6, 30, 20);
	settle(list);
	same(list.position, 1, 'a slow drag past half an item takes the next');
	drag(list, 0.3, 4);
	settle(list);
	same(list.position, 0, 'a short flick carries to the item before');
	drag(list, -1, 3);
	settle(list);
	same(list.position, 2, 'a hard flick coasts at most about one item more');
}
{
	const list = listOf(3);
	list.grab();
	list.drag(1);
	ok(list.position < 0 && list.position > -0.5, 'past the first it follows only in part');
	list.release();
	settle(list);
	same(list.position, 0);
}
{
	const list = listOf(5);
	list.goTo(4);
	settle(list);
	list.resize(2);
	same(list.position, 1, 'a list that shrinks stays on an item it has');
	list.resize(0);
	same(list.position, 0);
	same(list.moving, false);
}

console.log('repeaterCarousel: OK');
