export const INFO_SHOT_KINDS: readonly string[];
export type InfoShotScript = {
	gameType?: string;
	scenarios: {
		id: string;
		requires?: string[];
		steps: { op: string; screen?: string; block?: string }[];
	}[];
};
export type InfoShotSlot = { scenario: string; screen: string; block: string };
export type InfoShotSkip = { scenario: string; screen: string; block: string; reason: string };
export const contractAt: (value: unknown, path: string) => unknown;
export const scriptCaptures: (script: InfoShotScript) => InfoShotSlot[];
export const resolveBlock: (block: string, blocks: readonly string[] | null) => string | undefined;
export const infoShotSlots: (
	script: InfoShotScript,
	options?: {
		contract?: unknown;
		blocks?: readonly string[] | null;
		scenarios?: readonly string[];
	},
) => { slots: InfoShotSlot[]; skipped: InfoShotSkip[] };
