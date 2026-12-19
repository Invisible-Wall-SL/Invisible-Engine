import { setup, createActor } from 'xstate';
// import { inspect } from '@xstate/inspect';

import { isInfoOpen } from 'state-shared';

import type { IntermediateMachines } from './types';
import { context, type Context } from './machineContext';
import {
	STATE_RENDERING,
	STATE_IDLE,
	STATE_BET,
	STATE_AUTOBET,
	STATE_RESUME_BET,
} from './constants';

// states
const stateRendering = {
	on: {
		RENDERED: {
			target: 'idle',
		},
	},
};

// Where every paid round starts. None does while an info page is open, whatever sent the event — a
// button, a hotkey, a flow effect (`state-shared` `isInfoOpen`). A resumed round is already paid.
const noInfoPageOpen = () => !isInfoOpen();

const stateIdle = {
	on: {
		RESUME_BET: {
			target: 'resumeBet',
		},
		BET: {
			target: 'bet',
			guard: noInfoPageOpen,
		},
		AUTO_BET: {
			target: 'autoBet',
			guard: noInfoPageOpen,
		},
	},
};

// `onError` on each round state: an errored child with no handler stops the WHOLE game actor
// (XState 5), and a stopped actor takes no further `BET` — the controls stay dead until a reload.
const stateResumeBet = {
	invoke: {
		id: 'resumeBet',
		src: 'resumeBet' as const,
		onDone: 'idle',
		onError: 'idle',
	},
};

const stateBet = {
	invoke: {
		id: 'bet',
		src: 'bet' as const,
		onDone: 'idle',
		onError: 'idle',
	},
};

const stateAutoBet = {
	invoke: {
		id: 'autoBet',
		src: 'autoBet' as const,
		onDone: 'idle',
		onError: 'idle',
	},
};

const createGameActor = (intermediateMachines: IntermediateMachines) => {
	// machine
	const gameMachine = setup({
		types: {} as {
			context: Context;
		},
		actors: {
			bet: intermediateMachines.bet,
			autoBet: intermediateMachines.autoBet,
			resumeBet: intermediateMachines.resumeBet,
		},
	}).createMachine({
		context,
		initial: 'rendering',
		states: {
			[STATE_RENDERING]: stateRendering,
			[STATE_IDLE]: stateIdle, // Note: No intermediateMachines.idle exists
			[STATE_BET]: stateBet,
			[STATE_AUTOBET]: stateAutoBet,
			[STATE_RESUME_BET]: stateResumeBet,
		},
	});

	// create game actor
	const gameActor = createActor(gameMachine);

	return gameActor;
};

export { createGameActor };
