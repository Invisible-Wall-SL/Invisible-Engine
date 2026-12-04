/**
 * Where the in-game debug window (`apps/lines` `ForceOutcomePanel`) reaches the mock's `…/force`:
 * beside the engine endpoint, found the way `engineFacade.ts`'s `rgsLocation` finds it. Not shared
 * with the facade on purpose: this module is debug-only, and moving the facade's helpers out of it
 * changes every runtime's bytes (`check:runtime-bytes`) for no change in what it does.
 */

import { getDeliveryProfile, hostServicePath } from 'delivery-profile';

const buildBaseUrl = (rgsUrl: string): string => {
	if (!rgsUrl) return '';
	if (rgsUrl.startsWith('http://') || rgsUrl.startsWith('https://')) return rgsUrl;
	if (rgsUrl.startsWith('localhost') || rgsUrl.startsWith('127.0.0.1')) {
		return `http://${rgsUrl}`;
	}
	return `https://${rgsUrl}`;
};

/**
 * Where to POST, when the operator's page is the RGS's own origin (`rgs.source: 'host'`).
 *
 * Their wrapper resolves this server-side and hands it over as `GameSettings.service`, then builds
 * a RELATIVE request URL from it — so the game reaches the RGS without ever naming a host, and
 * without CORS. An empty base here is exactly that: fetch against the page.
 *
 * The profile's `endpoint` stays as the fallback for a page that states no `service`, which is what
 * keeps our own QA links working against a delivery build.
 */
const rgsLocation = (rgsUrl: string): { baseUrl: string; endpoint: string } => {
	const profile = getDeliveryProfile();
	if (profile.rgs.source === 'host') {
		return { baseUrl: '', endpoint: hostServicePath() ?? profile.rgs.endpoint };
	}
	return { baseUrl: buildBaseUrl(rgsUrl), endpoint: profile.rgs.endpoint };
};

/**
 * A route the mock answers beside the engine endpoint (`scripts/mock-force.mjs`): `…/rgs/engine`
 * becomes `…/<route>`, with `params` as its query. Null where the endpoint is not `…/rgs/engine`.
 */
export const rgsSiblingUrl = (
	rgsUrl: string,
	route: string,
	params: Record<string, string>,
): string | null => {
	const { baseUrl, endpoint } = rgsLocation(rgsUrl);
	if (!/\/rgs\/engine\/?$/.test(endpoint)) return null;
	const path = endpoint.replace(/\/rgs\/engine\/?$/, `/${route}`);
	return `${baseUrl}${path}?${new URLSearchParams(params).toString()}`;
};
