/**
 * The screen kept on through the Screen Wake Lock API. The browser lets the
 * lock go whenever the page is hidden – another app, the phone locked – and
 * may refuse it, for example on a low battery; a refusal stays silent, since
 * nothing should pop up in the middle of a battle.
 */

/** Keeps the screen on until the returned function is called, asking again each time the page shows. */
export function holdScreen(): () => void {
	if (!('wakeLock' in navigator)) return () => {};
	let sentinel: WakeLockSentinel | null = null;
	let held = true;
	/* A request on its way counts as held, so a quick hide and show asks once. */
	let pending = false;

	const request = async () => {
		if (pending || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
		pending = true;
		try {
			const next = await navigator.wakeLock.request('screen');
			/* Let go meanwhile: the lock that arrives late goes straight back. */
			if (held) sentinel = next;
			else next.release();
		} catch {
			/* Refused: the screen goes dark as it would without the app. */
		} finally {
			pending = false;
		}
	};

	document.addEventListener('visibilitychange', request);
	request();
	return () => {
		held = false;
		document.removeEventListener('visibilitychange', request);
		sentinel?.release();
		sentinel = null;
	};
}

/** Whether this browser keeps the screen on now: a lock asked for and given straight back. */
export async function tryScreen(): Promise<'unsupported' | 'refused' | 'ok'> {
	if (!('wakeLock' in navigator)) return 'unsupported';
	try {
		await (await navigator.wakeLock.request('screen')).release();
		return 'ok';
	} catch {
		return 'refused';
	}
}
