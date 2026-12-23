import type { CardFace } from './mockBackend';
import barracuda from './placeholders/tidal-barracuda.jpg?url';
import duncan from './placeholders/duncan-idaho.jpg?url';
import ornithopter from './placeholders/ornithopter.jpg?url';

/** The owner's three placeholder cards, which the mock deals until the card database exists. */
export const DEMO_FACES: CardFace[] = [
	{ id: 'ornithopter', name: 'Ornithopter', image: ornithopter },
	{ id: 'duncan', name: 'Duncan Idaho, Desert Envoy', image: duncan },
	{ id: 'barracuda', name: 'Tidal Barracuda', image: barracuda },
];
