<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import StorageWarning from '$lib/components/StorageWarning.svelte';
	import UpdateBar from '$lib/components/UpdateBar.svelte';
	import { storage } from '$lib/core/storage.svelte';
	import { dismissStartScreen } from '$lib/start-screen';
	import { theme } from '$lib/theme.svelte';

	let { children } = $props();

	/* The start screen's etching behind every page (app.css, .etched). Made
	   absolute, since a url() in a custom property resolves against the
	   stylesheet that reads it, not against the page. */
	const etching = `url('${new URL(asset('/start-screen-v2.webp'), location.href).href}')`;

	onMount(() => {
		theme.init();
		dismissStartScreen();
	});

	/* Raised once a visit: a failing browser fails on every write, and a sheet
	   coming back with each tap would stand in the way of the export it asks for. */
	let warned = $state(false);
	const warning = $derived(storage.failing && !warned);
</script>

<div class="etched min-h-dvh bg-zinc-900 text-white" style:--etching={etching} inert={warning}>
	{@render children()}
</div>

<UpdateBar />

{#if warning}
	<StorageWarning onclose={() => (warned = true)} />
{/if}
