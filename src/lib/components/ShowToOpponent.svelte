<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { toFragment } from '$lib/core/link';
	import type { Warband } from '$lib/core/types';
	import { shareLink } from '$lib/share';

	let { warband, title, onclose }: { warband: Warband; title: string; onclose: () => void } = $props();

	/* The code an opponent scans to see the warband's cards, with the link it
	   holds; `copied` and `failed` say what handing the link on came to. Without
	   a code – a browser that cannot pack the warband, a link too long for one –
	   the sheet says so in its place. Null while it is being made. */
	let showing = $state<{ url: string; svg: string; result: 'copied' | 'failed' | null } | { error: string } | null>(null);

	onMount(async () => {
		try {
			const url = location.origin + resolve('/view') + '#' + (await toFragment($state.snapshot(warband) as Warband));
			/* Loaded on the first code, so the pages do not carry it. */
			const QRCode = await import('qrcode');
			const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'L', margin: 4 });
			showing = { url, svg, result: null };
		} catch (error) {
			showing = { error: `This browser could not make the code: ${error instanceof Error ? error.message : error}` };
		}
	});

	async function share() {
		if (!showing || 'error' in showing) return;
		const result = await shareLink(showing.url);
		if (showing && !('error' in showing)) showing.result = result === 'copied' || result === 'failed' ? result : null;
	}

	function focusOnMount(node: HTMLElement) {
		node.focus();
	}
</script>

<div class="sheet-backdrop">
	<div class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="show-title">
		<h2 id="show-title">Show to opponent</h2>
		<p class="count">{title} as it is now – without photos, notes, background or past battles</p>
		{#if showing && 'error' in showing}
			<p class="notice">{showing.error}</p>
		{:else}
			<!-- White in either theme, as a camera reads a code: dark on light. Square
			     while the code is made, so the sheet keeps its height when it comes. -->
			<div class="mx-auto aspect-square w-full max-w-80 bg-white [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" role="img" aria-label="QR code">
				{#if showing}{@html showing.svg}{/if}
			</div>
			{#if showing?.result === 'copied'}
				<p class="mt-3 text-zinc-400">Link copied.</p>
			{:else if showing?.result === 'failed'}
				<label class="field-label mt-3" for="show-link">Copy the link</label>
				<input id="show-link" class="field-input" readonly value={showing.url} onfocus={(e) => e.currentTarget.select()} />
			{/if}
		{/if}
		<div class="sheet-actions">
			{#if showing && !('error' in showing)}
				<button type="button" class="btn" onclick={share}>Share link</button>
			{/if}
			<button type="button" class="btn" onclick={onclose} use:focusOnMount>Done</button>
		</div>
	</div>
</div>
