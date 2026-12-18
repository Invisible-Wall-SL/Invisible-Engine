<script lang="ts">
	import { stateBetDerived, stateI18nDerived } from 'state-shared';
	import { ReadoutText, getComponentParams } from 'engine-layout/svelte';
	import { resolveLocalizedText, type ResolvedTransform } from 'engine-layout';

	import { i18nDerived } from '../i18n/i18nDerived';

	/**
	 * Caption slice of the split HUD readout (§14.3 "separate coded parts").
	 * Reproduces `HudReadout`'s caption EXACTLY: the localized text per `source`
	 * (`i18nDerived.*`, `bet` → the active bet mode's label) with a `label` override.
	 *
	 * `<ReadoutText>` draws it from the instance's `caption*` params (font, fill, outline,
	 * align, and the text box with auto-fit). It honors the bind node's `transform.anchor`
	 * (the editor's alignment knob), defaulting to `{0.5,0}` — `UiLabel`'s stacked caption
	 * origin — so an instance that sets none of them renders as the coded label did.
	 */
	const { transform }: { transform?: ResolvedTransform } = $props();
	const stringParam = (key: string): string | undefined => {
		const params = getComponentParams();
		return typeof params[key] === 'string' ? (params[key] as string) : undefined;
	};

	const source = $derived(stringParam('source'));
	const labelOverride = $derived(stringParam('label'));

	// Localized caption per source — the EXACT selector `HudReadout` uses
	// (`win`: `i18nDerived.win()`; `bet`: the active bet mode label, falling back to
	// `i18nDerived.bet()`; `balance`/default: `i18nDerived.balance()`). `label`
	// overrides when set.
	const codedCaption = $derived.by(() => {
		switch (source) {
			case 'win':
				return i18nDerived.win();
			case 'bet': {
				// Authored bet-mode label (Invisible Game Config) is a source string — translate it.
				const betLabel = stateBetDerived.activeBetMode()?.text.betAmountLabel;
				return betLabel ? stateI18nDerived.translate(betLabel) : i18nDerived.bet();
			}
			case 'balance':
			default:
				return i18nDerived.balance();
		}
	});
	// An authored caption is a localization KEY (see `HudReadout` for the why).
	const caption = $derived(
		labelOverride === undefined ? codedCaption : resolveLocalizedText(labelOverride),
	);

	// Style, alignment and the optional text box all come from the instance's `caption*` params —
	// read once in `readoutTextLayout`, the same reading the editor previews.
</script>

<ReadoutText part="caption" text={caption} anchor={transform?.anchor} />
