import {
	getDeliveryProfile,
	hostServicePath,
	loadDeliveryProfile,
	readHostGameSettings,
} from 'delivery-profile';

/**
 * Where this page's backend is and who the player is: the same answer a slot build reads, from the
 * same delivery profile (`packages/delivery-profile`): baked at build time with
 * `PUBLIC_DELIVERY_PROFILE`, repointed by a `config.json` beside `index.html`, and — only while the
 * profile allows it — by `?rgs_url=` and `?sessionID=` on the launch URL. An operator's embed page
 * can hand over the token and the service path (`params.GameSettings`) exactly as it does for a slot.
 *
 * No RGS at all (a plain internal build, no `rgs_url`) means the mock: the page still plays.
 */
export type Connection =
	| { kind: 'mock' }
	| { kind: 'rgs'; url: string; session: string; withCredentials: boolean; simpleRequest: boolean }
	| { kind: 'error'; message: string };

const withScheme = (raw: string): string => {
	if (!raw || /^https?:\/\//.test(raw)) return raw;
	if (raw.startsWith('localhost') || raw.startsWith('127.0.0.1')) return `http://${raw}`;
	return `https://${raw}`;
};

export const resolveConnection = async (search = location.search): Promise<Connection> => {
	await loadDeliveryProfile();
	const profile = getDeliveryProfile();
	const params = new URLSearchParams(search);
	if (params.get('mock') === '1' && profile.rgs.allowUrlOverride) return { kind: 'mock' };

	const host = readHostGameSettings();
	const session =
		(profile.session.source === 'host' ? host?.token : '') ||
		params.get(profile.session.param) ||
		params.get('sessionID') ||
		'';

	let url: string;
	if (profile.rgs.source === 'host') {
		url = hostServicePath() ?? profile.rgs.endpoint;
	} else {
		const base = profile.rgs.allowUrlOverride
			? params.get('rgs_url') || profile.rgs.baseUrl
			: profile.rgs.baseUrl;
		if (!base && profile.id === 'internal') return { kind: 'mock' };
		url = `${withScheme(base)}${profile.rgs.endpoint}`;
	}
	if (!session && profile.session.required)
		return {
			kind: 'error',
			message: 'No session: the launch did not hand this game a player session.',
		};
	return {
		kind: 'rgs',
		url,
		session,
		withCredentials: profile.rgs.withCredentials,
		simpleRequest: profile.rgs.simpleRequest,
	};
};
