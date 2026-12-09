/**
 * Why a pod's status could not be read, as the /comfyui card and the admin fleet editor show it:
 * a short chip, with the sentence that explains it in the chip's tooltip. ONE list, shared by the
 * server (`$lib/server/runpod.ts` classifies into these codes) and both pages, so a code added on
 * the server without a label is a type error rather than a chip that silently reads "unknown".
 */
export const RUNPOD_FAILURE_LABELS = {
	'no-key': 'no API key',
	auth: 'key refused',
	'rate-limited': 'rate limited',
	'api-error': 'RunPod error',
	unreachable: 'RunPod unreachable',
	schema: 'API changed',
	'not-found': 'pod not found',
} as const;

export type RunpodFailureCode = keyof typeof RUNPOD_FAILURE_LABELS;

export interface RunpodFailure {
	code: RunpodFailureCode;
	/** One sentence for the tooltip: what happened and what to do about it. */
	detail: string;
}

export function podStatusReasonLabel(reason: RunpodFailure | undefined): string {
	return reason ? RUNPOD_FAILURE_LABELS[reason.code] : 'unknown';
}

export function podStatusReasonTitle(reason: RunpodFailure | undefined): string {
	return reason?.detail ?? 'RunPod did not report a status for this pod.';
}

/** A Start can't help when the pod is gone or the key can't act on it. */
export function podStartBlocked(reason: RunpodFailure | undefined): boolean {
	return reason?.code === 'not-found' || reason?.code === 'auth' || reason?.code === 'no-key';
}
