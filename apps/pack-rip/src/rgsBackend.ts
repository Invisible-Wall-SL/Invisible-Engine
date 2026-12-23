import type { Opening, PackRipBackend, PackTier } from 'game-config/src/packContract';

/**
 * `PackRipBackend` over HTTP, to whatever RGS the delivery profile names (`connection.ts`).
 *
 * The wire is a PROPOSAL for the backend team, shaped like the slots' (`POST {url}?sid=…&seq=n`
 * with a JSON array of actions), so one RGS can serve both:
 *
 *   [{ "action": "packTiers" }]                                 → { "tiers": PackTier[] }
 *   [{ "action": "packOpen", "context": { "tierId": "core" } }] → { "opening": Opening }
 *   [{ "action": "packOpen", "context": { "fromBonusPack": "b12" } }]
 *
 * plus `"balance"` (number) on every answer, shown when present. An error answer is
 * `{ "error": { "code": string, "message": string } }`. The shapes of `PackTier` and `Opening` are
 * the ones in `types.ts`; a card's `image` is a URL the page loads with CORS.
 */
export type RgsOptions = {
	url: string;
	session: string;
	withCredentials: boolean;
	simpleRequest: boolean;
	onBalance?: (balance: number) => void;
};

export class RgsPackRipBackend implements PackRipBackend {
	private seq = 0;

	constructor(private readonly options: RgsOptions) {}

	async tiers(): Promise<PackTier[]> {
		const answer = await this.post<{ tiers: PackTier[] }>({ action: 'packTiers' });
		return answer.tiers;
	}

	async open(request: { tierId: string; fromBonusPack?: string }): Promise<Opening> {
		const context = request.fromBonusPack
			? { fromBonusPack: request.fromBonusPack }
			: { tierId: request.tierId };
		const answer = await this.post<{ opening: Opening }>({ action: 'packOpen', context });
		return answer.opening;
	}

	private async post<T>(action: { action: string; context?: unknown }): Promise<T> {
		const { url, session, withCredentials, simpleRequest } = this.options;
		const target = new URL(url, location.href);
		if (session) target.searchParams.set('sid', session);
		target.searchParams.set('seq', String(this.seq++));
		const response = await fetch(target, {
			method: 'POST',
			credentials: withCredentials ? 'include' : 'omit',
			headers: {
				'Content-Type': simpleRequest ? 'text/plain;charset=UTF-8' : 'application/json',
			},
			body: JSON.stringify([action]),
		});
		if (!response.ok) throw new Error(`The game server answered HTTP ${response.status}`);
		const body = (await response.json()) as T & {
			balance?: number;
			error?: { code: string; message: string };
		};
		if (body.error) throw new Error(body.error.message || body.error.code);
		if (typeof body.balance === 'number') this.options.onBalance?.(body.balance);
		return body;
	}
}
