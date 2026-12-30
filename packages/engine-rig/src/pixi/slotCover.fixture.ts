/**
 * Offline fixture for a slot object that stands in for its slot's picture (`RigView.coverSlot`, what
 * a Dial Roll on a rig's slot does while it shows): the picture is not drawn and the slot's opacity
 * does not fade the object; given back, the slot draws exactly as before, and no other slot changes.
 *
 *   pnpm check:all --only engine-rig
 */
import { Container, Mesh, Texture } from 'pixi.js';
import { AtlasAttachmentLoader, SkeletonJson, TextureAtlas } from '../../index';
import { RigPageTexture } from './pageTexture';
import { RigView } from './RigView';

let failures = 0;
const check = (label: string, actual: unknown, expected: unknown): void => {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		console.log(`  ok  ${label}`);
		return;
	}
	failures += 1;
	console.log(`FAIL  ${label}\n        expected ${e}\n        actual   ${a}`);
};

const REGION = { width: 10, height: 10 };
const atlas = new TextureAtlas(
	'page.png\nsize: 64,64\nfilter: Linear,Linear\nicon\nbounds: 0,0,10,10\nrim\nbounds: 10,0,10,10\n',
);
for (const page of atlas.pages) page.setTexture(RigPageTexture.from(Texture.WHITE.source));
const data = new SkeletonJson(new AtlasAttachmentLoader(atlas)).readSkeletonData({
	skeleton: {},
	bones: [{ name: 'root' }, { name: 'Icon', parent: 'root', x: 5, y: 7 }],
	slots: [
		{ name: 'icon', bone: 'Icon', attachment: 'icon' },
		{ name: 'rim', bone: 'root', attachment: 'rim' },
	],
	skins: [{ name: 'default', attachments: { icon: { icon: REGION }, rim: { rim: REGION } } }],
	animations: {
		spin: { slots: { icon: { rgba: [{ time: 0, color: 'ffffff00' }] } } },
		hit: { slots: { icon: { rgba: [{ time: 0, color: 'ffffffff' }] } } },
	},
});

const view = new RigView({ skeletonData: data, autoUpdate: false });
const roll = new Container();
const pose = (animation: 'spin' | 'hit') => {
	view.state.setAnimation(0, animation, false);
	view.update(0);
	view.syncDisplay();
};
/** The slot pictures drawn, and whether the object on the slot is. */
const drawn = () => ({
	pictures: view.children.filter((c) => c instanceof Mesh && c.visible).length,
	roll: roll.visible && roll.alpha,
	at: [Math.round(roll.x), Math.round(roll.y)],
});

view.addSlotObject('icon', roll);
pose('hit');
check('a slot object draws over the slot’s picture', drawn(), {
	pictures: 2,
	roll: 1,
	at: [5, -7],
});
pose('spin');
check('and goes with the slot’s opacity', [drawn().pictures, drawn().roll], [1, false]);

view.coverSlot('icon', true);
view.syncDisplay();
check('covering, it draws on a slot keyed to 0 opacity, on its bone', drawn(), {
	pictures: 1,
	roll: 1,
	at: [5, -7],
});
pose('hit');
check('and the picture stays hidden when a pose shows it again', drawn(), {
	pictures: 1,
	roll: 1,
	at: [5, -7],
});

view.coverSlot('icon', false);
view.syncDisplay();
check('given back, the slot draws as before', drawn(), { pictures: 2, roll: 1, at: [5, -7] });
pose('spin');
check('and its opacity fades the object again', [drawn().pictures, drawn().roll], [1, false]);
view.coverSlot('rim', true);
check('a slot with nothing on it is left alone', drawn().pictures, 1);

if (failures) throw new Error(`${failures} slot cover assertion(s) FAILED`);
console.log('\nAll slot cover assertions passed.');
