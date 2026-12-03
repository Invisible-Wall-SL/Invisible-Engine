/**
 * The held force every mock answers for the in-game debug window (`DebugForcePanel` in apps/lines):
 *
 *   GET  …/forces?sid=<sid>               → { ok, allowed, menu: ForceEntry[], held: string | null }
 *   POST …/force?sid=<sid>&beat=<spec>    → held for that session's next round (`beat=` clears it)
 *
 * A `ForceEntry` is `{ spec, label, group }`: `spec` is what `…/force` takes, so the window holds an
 * entry without knowing any mock's grammar. Forcing is an authoring tool: a mock built without
 * `allowForce` answers both routes with `allowed: false` / 403, never a forced round.
 *
 * `parseBaseForce` is the grammar of the mocks that had none (lines / ways / cluster / scatter, book):
 *   feature     the round enters the free-spin feature
 *   retrigger   the feature's first free spin lands the trigger again (with `feature`, or on its own
 *               for a round that enters the feature by itself)
 *   wilds       every feature wild lands (expanding / growing wilds)
 *   bigwin      the book mock's captured top-tier board
 *   win:<x>     the base spin pays at least x × the stake
 */

/** The win steps the window offers: a small win and the big-win ladder the harness forces. */
export const WIN_STEPS = [1, 5, 10, 20, 40, 70, 120];

/** @typedef {{ spec: string, label: string, group: string }} ForceEntry */

/** The menu entries for the forced-win steps. */
export const winEntries = () =>
	WIN_STEPS.map((x) => ({ spec: `win:${x}`, label: `Win ≥ ${x}× stake`, group: 'Wins' }));

/**
 * @param {string} spec
 * @param {{ feature?: boolean, retrigger?: boolean, wilds?: boolean, bigWin?: boolean }} can what
 *   this game deals
 * @returns {{ force: { feature?: true, retrigger?: true, wilds?: true, bigWin?: true, winX?: number } } | { errors: string[] }}
 */
export const parseBaseForce = (spec, can) => {
	const force = {};
	const errors = [];
	const tokens = String(spec ?? '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);
	if (!tokens.length) errors.push('an empty force');
	for (const token of tokens) {
		const [name, ...args] = token.split(':');
		if (name === 'feature' && !args.length) {
			if (!can.feature) errors.push(`${token}: this game has no free spins`);
			force.feature = true;
		} else if (name === 'retrigger' && !args.length) {
			if (!can.retrigger) errors.push(`${token}: this game cannot force a retrigger`);
			force.retrigger = true;
		} else if (name === 'wilds' && !args.length) {
			if (!can.wilds) errors.push(`${token}: this game has no expanding or growing wilds`);
			force.wilds = true;
		} else if (name === 'bigwin' && !args.length) {
			if (!can.bigWin) errors.push(`${token}: this game has no captured big win`);
			force.bigWin = true;
		} else if (name === 'win' && args.length === 1) {
			const x = Number(args[0]);
			if (!(Number.isFinite(x) && x > 0)) errors.push(`${token}: a positive multiple of the stake`);
			force.winX = x;
		} else {
			errors.push(`unknown force "${token}"`);
		}
	}
	if (force.winX !== undefined && (force.feature || force.bigWin))
		errors.push('win:<x> is a base-game win: it cannot ride a feature or a big win');
	return errors.length ? { errors } : { force };
};

/**
 * Answer `…/force` and `…/forces` for a mock, or return false for any other route.
 *
 * @param {{ req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, url: URL,
 *   send: (req: unknown, res: unknown, status: number, body: unknown) => unknown,
 *   allowForce: boolean,
 *   hold: (sid: string, spec: string) => { status: number, body: unknown },
 *   menu: (sid: string) => ForceEntry[],
 *   held: (sid: string) => string | null }} o
 */
export const answerForceRoutes = ({ req, res, url, send, allowForce, hold, menu, held }) => {
	const isForce = /\/force\/?$/.test(url.pathname);
	const isMenu = /\/forces\/?$/.test(url.pathname);
	if (!isForce && !isMenu) return false;
	if (req.method !== 'GET' && req.method !== 'POST') return false;
	const sid = url.searchParams.get('sid');
	if (!sid) {
		send(req, res, 400, { error: 'missing sid' });
		return true;
	}
	if (isMenu) {
		send(req, res, 200, {
			ok: true,
			allowed: allowForce,
			menu: allowForce ? menu(sid) : [],
			held: allowForce ? held(sid) : null,
		});
		return true;
	}
	if (!allowForce) {
		send(req, res, 403, { ok: false, errors: ['forcing is off on this mock'] });
		return true;
	}
	const { status, body } = hold(sid, url.searchParams.get('beat') ?? '');
	send(req, res, status, body);
	return true;
};
