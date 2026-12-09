import Modals from './src/components/Modals.svelte';
import BuyBonusConfirm from './src/components/BuyBonusConfirm.svelte';
import RoundStartConfirm from './src/components/RoundStartConfirm.svelte';
import MessageToast from './src/components/MessageToast.svelte';
import GameVersion from './src/components/GameVersion.svelte';
import GlobalStyle from './src/components/GlobalStyle.svelte';
import DebugMenu from './src/components/DebugMenu.svelte';
import ConnectionOverlay from './src/components/ConnectionOverlay.svelte';

import messagesMap from './src/i18n/messagesMap';
import { i18nDerived } from './src/i18n/i18nDerived';

export * from './src/types';
export { registerBuyFeature } from './src/registerBuyFeature.svelte';
export { registerHudMenus } from './src/registerHudMenus.svelte';
export { repeaterSource } from './src/engineSources.svelte';
export { stateBonus, stateBonusDerived, commitSelectedBetMode } from './src/stateBonus.svelte';

export {
	messagesMap,
	i18nDerived,
	Modals,
	BuyBonusConfirm,
	RoundStartConfirm,
	MessageToast,
	GameVersion,
	GlobalStyle,
	DebugMenu,
	ConnectionOverlay,
};
