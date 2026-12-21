<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { APP_NAME, APP_TITLE, STAGE } from '$lib/app';
	import { DEFAULT_COLOUR } from '$lib/colour';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import ReleaseBar from '$lib/components/ReleaseBar.svelte';
	import ShowToOpponent from '$lib/components/ShowToOpponent.svelte';
	import { MONTHS } from '$lib/core/history';
	import { toRoster } from '$lib/core/roster';
	import {
		deleteWarband,
		loadFavourite,
		loadListFilter,
		loadPhotos,
		loadWarbands,
		requestPersistence,
		saveFavourite,
		saveListFilter,
		saveWarband,
		type ListFilter
	} from '$lib/core/storage.svelte';
	import { fileName, judge, readWarbandFile, toFile, type Known, type Verdict } from '$lib/core/transfer';
	import type { Figure, Warband } from '$lib/core/types';
	import { warbandCost, validate } from '$lib/core/validate';
	import { purse } from '$lib/core/warband';
	import { rosterPdf } from '$lib/pdf/roster';
	import { safeName, shareFile, type ShareResult } from '$lib/share';
	import { systems, upgraded } from '$lib/systems';
	import { isDeckOrBuilder, readDeckFile } from '$lib/systems/wyrdcry-file';

	let warbands = $state<Warband[]>([]);
	/* Until the first read, so an empty list does not flash as "No warbands yet". */
	let loaded = $state(false);

	/* The starred warband's id; null when none is, or the one starred is gone. */
	let favourite = $state<string | null>(null);

	/* What the list is narrowed to; null shows every warband. */
	let filter = $state<ListFilter | null>(null);
	/* Whether the rows of games and factions under the heading are unfolded. */
	let filterOpen = $state(false);

	/* The known games these warbands belong to, A to Z; the filter offers only these. */
	function gamesOf(list: Warband[]): string[] {
		return [...new Set(list.map((w) => w.game))]
			.filter((id) => systems[id])
			.sort((a, b) => systems[a].game.name.localeCompare(systems[b].game.name, 'en'));
	}

	/* The factions of one game that have a warband here, A to Z by name. */
	function factionsOf(list: Warband[], game: string): { id: string; name: string }[] {
		const ids = new Set(list.filter((w) => w.game === game).map((w) => w.factionId));
		return (systems[game]?.factions ?? [])
			.filter((f) => ids.has(f.id))
			.map((f) => ({ id: f.id, name: f.name }))
			.sort((a, b) => a.name.localeCompare(b.name, 'en'));
	}

	/* Worth a funnel once there are two games, or one game with two factions. */
	function filterable(list: Warband[]): boolean {
		const g = gamesOf(list);
		return g.length > 1 || (g.length === 1 && factionsOf(list, g[0]).length > 1);
	}

	/*
	 * The filter as these warbands can still carry it: a faction without a
	 * warband falls back to its game, a game without one to every warband, and
	 * a game alone where it is the only one filters nothing, so it is none.
	 */
	function normalised(f: ListFilter | null, list: Warband[]): ListFilter | null {
		const g = gamesOf(list);
		if (!f || !g.includes(f.game)) return null;
		const factions = factionsOf(list, f.game);
		const faction = f.faction && factions.length > 1 && factions.some((x) => x.id === f.faction) ? f.faction : null;
		if (!faction && g.length < 2) return null;
		return { game: f.game, faction };
	}

	const matches = (f: ListFilter, w: Warband) => w.game === f.game && (!f.faction || w.factionId === f.faction);

	const games = $derived(gamesOf(warbands));
	/* The game whose factions the rows offer: the one picked, or the only one. */
	const factionGame = $derived(filter?.game ?? (games.length === 1 ? games[0] : null));
	const factions = $derived(factionGame ? factionsOf(warbands, factionGame) : []);
	const canFilter = $derived(filterable(warbands));
	const shown = $derived(filter ? warbands.filter((w) => matches(filter!, w)) : warbands);
	/* The chip names the deepest pick only: a faction tells its game. */
	const picked = $derived(
		filter ? (filter.faction ? factions.find((f) => f.id === filter!.faction)?.name : systems[filter.game]?.game.name) : null
	);

	/* A to Z by the name the list shows, as the Warband Deck has it, the starred one first. */
	async function refresh() {
		const [stored, starred, remembered] = await Promise.all([loadWarbands(), loadFavourite(), loadListFilter()]);
		const all = stored.map(upgraded);
		const title = (w: Warband) => w.name.trim() || systems[w.game]?.factions.find((f) => f.id === w.factionId)?.name || '';
		const first = (w: Warband) => (w.id === starred ? 0 : 1);
		warbands = all.sort((a, b) => first(a) - first(b) || title(a).localeCompare(title(b), 'en'));
		favourite = all.some((w) => w.id === starred) ? starred : null;
		/* Never to a game or faction whose last warband has gone: that would leave the list empty. */
		const kept = normalised(remembered, all);
		if (JSON.stringify(kept) !== JSON.stringify(remembered)) await saveListFilter(kept);
		filter = kept;
		if (!filterable(all)) filterOpen = false;
		loaded = true;
	}

	/* The pick stays on this device. Folded away, the button tapped goes with
	   the rows, so the focus is put on the funnel. */
	async function setFilter(next: ListFilter | null, fold: boolean, refocus = true) {
		filter = normalised(next, warbands);
		if (fold) filterOpen = false;
		await saveListFilter(filter);
		if (!fold || !refocus) return;
		await tick();
		document.getElementById('list-filter-toggle')?.focus();
	}

	/* A game with factions to choose from keeps the rows open for them. */
	function pickGame(game: string | null) {
		setFilter(game ? { game, faction: null } : null, !game || factionsOf(warbands, game).length < 2);
	}

	/* The faction picked once more is let go, back to its game. */
	function pickFaction(faction: string | null) {
		if (!factionGame) return;
		setFilter({ game: factionGame, faction: faction === filter?.faction ? null : faction }, true);
	}
	refresh();

	/* One at most: starring a warband takes the star from the one that had it.
	   The row moves, so the focus is put back on its star. */
	async function star(id: string) {
		if (!(await saveFavourite(favourite === id ? null : id))) return;
		await refresh();
		await tick();
		document.getElementById(`star-${id}`)?.focus();
	}

	/* The warband whose actions are open, and the warband shown to an opponent. */
	let acting = $state<string | null>(null);
	let presented = $state<{ warband: Warband; title: string } | null>(null);

	function openActions(id: string, from: HTMLElement) {
		opener = from;
		acting = id;
		notify(null);
	}

	/* Back to the row's button, once the page is no longer inert. */
	async function closeActions() {
		acting = null;
		await tick();
		opener?.focus();
	}

	/* The sheet goes first, so what the action says is not hidden behind it. */
	function act(run: (w: Warband) => void) {
		const w = warbands.find((x) => x.id === acting);
		closeActions();
		if (w) run(w);
	}

	function showToOpponent() {
		const w = warbands.find((x) => x.id === acting);
		presented = w ? { warband: w, title: summary(w.id).title } : null;
		acting = null;
	}

	async function closeShow() {
		presented = null;
		await tick();
		opener?.focus();
	}

	function askFromActions() {
		const id = acting;
		acting = null;
		if (id && opener) ask(id, opener);
	}

	/* The warband a delete has been asked for, held until it is confirmed. */
	let condemned = $state<string | null>(null);
	/* The row's actions button, where the focus goes back to when a sheet closes. */
	let opener: HTMLElement | null = null;

	/* What the export asked for from the sheet came to, said inside it. */
	let sheetNote = $state<{ text: string; error: boolean } | null>(null);
	/* While the share sheet is open, so nothing overtakes the export. */
	let exporting = $state(false);

	function ask(id: string, from: HTMLElement) {
		opener = from;
		condemned = id;
		sheetNote = null;
		/* One layer at a time: a message from before would lie on the sheet. */
		notify(null);
	}

	/* The page takes focus again only once it is no longer inert. */
	async function cancel() {
		if (exporting) return;
		condemned = null;
		await tick();
		opener?.focus();
	}

	/* The warband lives on this device only, so this loses it for good. */
	async function remove(id: string, exported: boolean) {
		const name = summary(id).title;
		if (!(await deleteWarband(id))) {
			/* The sheet stays: closed, it would leave the warband in the list under a "deleted". */
			sheetNote = { text: `${exported ? 'Exported, but this' : 'This'} browser refused to delete it.`, error: true };
			return;
		}
		condemned = null;
		await refresh();
		notify(exported ? `${name} exported and deleted.` : `${name} deleted.`);
	}

	/*
	 * Deletes only once the share sheet has taken the file. A download is not
	 * proof of that – in the installed iOS app it only opens a preview – so the
	 * delete is then left to a second, deliberate tap.
	 */
	async function exportAndDelete() {
		const id = condemned;
		const w = warbands.find((x) => x.id === id);
		if (!id || !w || exporting) return;
		exporting = true;
		sheetNote = null;
		let result: ShareResult;
		try {
			result = await shareFile(warbandFile(w));
		} catch (error) {
			sheetNote = { text: `The export failed, nothing was deleted: ${error instanceof Error ? error.message : error}`, error: true };
			return;
		} finally {
			exporting = false;
		}
		/* The sheet may have been closed meanwhile, or opened for another warband. */
		if (condemned !== id) return;
		if (result === 'shared') remove(id, true);
		else if (result === 'downloaded') sheetNote = { text: 'Downloaded as JSON. Check that the file is there, then delete.', error: false };
		else sheetNote = { text: 'Not exported – nothing deleted.', error: false };
	}

	/* Into the sheet as it opens, on the answer that keeps the warband. */
	function focusOnMount(node: HTMLElement) {
		node.focus();
	}

	/* What an export or a roster came to. A notice goes by itself, an error
	   stays until it is tapped away or the next one comes. */
	let message = $state<{ text: string; error: boolean } | null>(null);
	let messageTimer: ReturnType<typeof setTimeout> | undefined;

	function notify(text: string | null, error = false) {
		clearTimeout(messageTimer);
		message = text ? { text, error } : null;
		if (text && !error) messageTimer = setTimeout(() => (message = null), 4000);
	}

	/* The share sheet is its own answer; what is said afterwards names the file it took. */
	function report(result: ShareResult, kind: 'JSON' | 'PDF') {
		if (result === 'downloaded') notify(`Downloaded as ${kind}.`);
		else if (result === 'shared') notify(`Exported as ${kind}.`);
		else notify(null);
	}

	function warbandFile(w: Warband): File {
		const payload = JSON.stringify(toFile(w), null, 2);
		return new File([payload], fileName(safeName(summary(w.id).title)), { type: 'application/json' });
	}

	async function exportWarband(w: Warband) {
		report(await shareFile(warbandFile(w)), 'JSON');
	}

	/* Building takes a moment on a phone, loading pdfmake and the fonts on the
	   first run. A second tap meanwhile would build it twice. */
	let buildingRoster = false;

	async function exportRoster(w: Warband) {
		const s = systems[w.game];
		const f = s?.factions.find((x) => x.id === w.factionId);
		if (!s || !f || buildingRoster) return;
		buildingRoster = true;
		notify('Building the roster…');
		try {
			report(await shareFile(await rosterPdf(toRoster(w, f, s.game))), 'PDF');
		} catch (error) {
			notify(`The roster could not be built: ${error instanceof Error ? error.message : error}`, true);
		} finally {
			buildingRoster = false;
		}
	}

	/* ── Import ─────────────────────────────────── */

	let fileInput: HTMLInputElement | undefined = $state();

	/* A file read and checked, held until the sheet is answered. */
	let candidate = $state<{ warband: Warband; verdict: Verdict; title: string; label: string; excess: string[]; hints: string[] } | null>(null);

	const known: Known = {
		game: (id) => systems[id]?.game.name ?? null,
		faction: (game, id) => systems[game]?.factions.find((f) => f.id === id)?.name ?? null,
		/* The Wyrdcry Warband Deck's and the Warband Builder's files. */
		other: (parsed) => (isDeckOrBuilder(parsed) ? readDeckFile(parsed) : null)
	};

	async function onPick(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		/* Reset, otherwise the same file does not fire a change event twice. */
		input.value = '';
		if (!file) return;

		let text: string;
		try {
			text = await file.text();
		} catch {
			notify('That file could not be read.', true);
			return;
		}
		const result = readWarbandFile(text, known);
		if (!result.ok) {
			notify(result.message, true);
			return;
		}
		const w = upgraded(result.warband);
		const s = systems[w.game];
		const f = s.factions.find((x) => x.id === w.factionId)!;
		notify(null);
		candidate = {
			warband: w,
			verdict: judge(w, warbands.find((x) => x.id === w.id) ?? null),
			title: w.name.trim() || f.name,
			label: `${s.game.name} • ${f.name}`,
			/* Imported as it is: the file is the player's state, and building is
			   what keeps a warband within its limits, not reading it back. */
			excess: [...new Set(validate(w, s.game, f).filter((i) => i.kind === 'excess').map((i) => i.message))],
			hints: result.hints ?? []
		};
	}

	/* The file's state as it is, its date included: it is not a new change. A
	   battle running on this device stays, as the Warband Deck keeps it; the
	   photos of fighters the file does not have go. */
	async function confirmImport() {
		if (!candidate) return;
		const title = candidate.title;
		const warband = $state.snapshot(candidate.warband) as Warband;
		const saved = await saveWarband(warband, false);
		/* A warband just imported is never hidden by the filter. */
		if (saved && filter && !matches(filter, warband)) await setFilter(null, true, false);
		if (saved) {
			await loadPhotos(warband.id, warband.fighters.map((f) => f.instanceId));
			await requestPersistence();
		}
		candidate = null;
		await refresh();
		if (saved) notify(`${title} imported.`);
		else notify(`${title} could not be stored – this browser refused it.`, true);
	}

	/* Spelled out rather than left to toLocaleString, whose output differs between engines. */
	function when(iso: string): string {
		const d = new Date(iso);
		const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
		return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${time}`;
	}

	function summary(id: string) {
		const w = warbands.find((x) => x.id === id)!;
		const s = systems[w.game];
		const f = s?.factions.find((x) => x.id === w.factionId);
		const fighters = `${w.fighters.length} ${w.fighters.length === 1 ? 'fighter' : 'fighters'}`;
		if (!s || !f) return { title: w.name || 'Warband', label: 'Unknown faction', values: [] as Figure[], fighters, cost: '', status: 'missing', known: false };
		const issues = validate(w, s.game, f);
		return {
			/* A warband saved without a name goes by its faction's. */
			title: w.name.trim() || f.name,
			label: `${s.game.name} • ${f.name}`,
			/* The campaign's figures; a game without a campaign has none. */
			values: s.game.campaign?.brief?.(w) ?? (s.game.campaign?.values?.(w) ?? []).map((v) => ({ ...v, short: v.label })),
			fighters,
			cost: `${warbandCost(w, f)} / ${purse(w, s.game, f)} ${s.game.currency}`,
			/* Past its limits is not the same as unfinished: an import or a corrected
			   rule can leave a warband there, and building never does. */
			status: w.disbanded ? 'disbanded' : issues.some((i) => i.kind === 'excess') ? 'excess' : issues.length ? 'missing' : 'valid',
			/* A roster reads the faction; without it there is nothing to print. */
			known: true
		};
	}
</script>

<svelte:head>
	<title>{APP_TITLE}</title>
</svelte:head>

<!-- Out of reach while the sheet asks, so the keyboard and a screen reader stay in it. -->
<div inert={acting !== null || presented !== null || condemned !== null || candidate !== null}>
	<PageHeader title={APP_NAME} badge={STAGE} />
	<ReleaseBar />

	<main class="mx-auto max-w-2xl space-y-6 p-5 text-sm">
		<div class="grid grid-cols-2 gap-2">
			<a
				href={resolve('/build')}
				class="flex items-center justify-center rounded bg-[#125E3C] px-8 py-4 text-center text-lg font-semibold text-white transition hover:bg-[#16754A] focus-visible:bg-[#16754A]"
			>
				New warband
			</a>
			<button
				type="button"
				class="flex items-center justify-center rounded border border-zinc-700 bg-zinc-800 px-8 py-4 text-center text-lg font-semibold text-zinc-200 transition hover:bg-zinc-700 focus-visible:bg-zinc-700"
				onclick={() => fileInput?.click()}
			>
				Import warband
			</button>
			<input bind:this={fileInput} type="file" accept="application/json,.json" class="hidden" onchange={onPick} />
		</div>

		<section>
			<div class="mb-1.5 flex items-center justify-between gap-3">
				<p class="field-label mb-0!">
					Your warbands{#if loaded && warbands.length > 0}{' '}({filter ? `${shown.length} of ${warbands.length}` : warbands.length}){/if}
				</p>
				<!-- Pulled into the heading's height, so the list does not move down for it. -->
				{#if canFilter}
					<div class="-my-2 flex items-center">
						{#if filter}
							<button
								type="button"
								class="field-label mb-0! flex h-8 items-center gap-1.5 px-1 text-zinc-200 transition hover:text-white focus-visible:text-white"
								aria-label="Show all warbands"
								onclick={() => setFilter(null, true)}
							>
								{picked}<span aria-hidden="true">×</span>
							</button>
						{/if}
						<button
							type="button"
							class="-mr-2 flex h-8 w-8 items-center justify-center transition hover:text-white focus-visible:text-white {filterOpen || filter
								? 'text-zinc-200'
								: 'text-zinc-400'}"
							id="list-filter-toggle"
							aria-label="Filter warbands"
							aria-expanded={filterOpen}
							aria-controls={filterOpen ? 'list-filter' : undefined}
							title="Filter warbands"
							onclick={() => (filterOpen = !filterOpen)}
						>
							<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
								<path d="M2 3h12l-4.5 5.5V13l-3 1.5V8.5z" />
							</svg>
						</button>
					</div>
				{/if}
			</div>
			{#if filterOpen && canFilter}
				<!-- In the heading's lettering, so it reads as part of it rather than a control of its own.
				     The games first where there are several, then the factions of the game picked;
				     where the factions are the only row, All leads it. -->
				<div id="list-filter" class="mb-2">
					{#if games.length > 1}
						<div class="field-label mb-0! flex flex-wrap items-center">
							{#each [null, ...games] as id, i (id ?? 'all')}
								{#if i}<span class="px-1.5" aria-hidden="true">·</span>{/if}
								<button
									type="button"
									class="py-1.5 uppercase transition hover:text-white focus-visible:text-white {(filter?.game ?? null) === id
										? 'text-zinc-200 underline underline-offset-3'
										: ''}"
									aria-pressed={(filter?.game ?? null) === id}
									onclick={() => pickGame(id)}
								>
									{id ? systems[id].game.name : 'All'}
								</button>
							{/each}
						</div>
					{/if}
					{#if factions.length > 1}
						<div class="field-label mb-0! flex flex-wrap items-center {games.length > 1 ? 'mt-1' : ''}">
							{#each games.length > 1 ? factions : [null, ...factions] as f, i (f?.id ?? 'all')}
								{#if i}<span class="px-1.5" aria-hidden="true">·</span>{/if}
								<button
									type="button"
									class="py-1.5 uppercase transition hover:text-white focus-visible:text-white {(filter?.faction ?? null) === (f?.id ?? null)
										? 'text-zinc-200 underline underline-offset-3'
										: ''}"
									aria-pressed={(filter?.faction ?? null) === (f?.id ?? null)}
									onclick={() => pickFaction(f?.id ?? null)}
								>
									{f ? f.name : 'All'}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
			{#if !loaded}
				<!-- Read in a moment; nothing to say until then. -->
			{:else if warbands.length === 0}
				<p class="text-zinc-400">No warbands yet.</p>
			{:else}
				<ul class="space-y-2">
					{#each shown as w (w.id)}
						{@const s = summary(w.id)}
						<!-- The deck's colour runs down the left edge, so a warband is found by it at a glance. -->
						<li
							class="flex items-center gap-3 rounded-md border border-zinc-700 bg-zinc-800 p-3"
							style="border-left: 10px solid {w.colour ?? DEFAULT_COLOUR}"
						>
							<!-- Reaches to the row's edges like the actions, so the whole height is its tap target. -->
							<button
								type="button"
								id="star-{w.id}"
								class="-my-3 -mr-3 -ml-3 flex w-11 shrink-0 items-center justify-center self-stretch transition hover:text-white focus-visible:text-white {favourite ===
								w.id
									? 'text-zinc-200'
									: 'text-zinc-400'}"
								aria-label="Favourite: {s.title}"
								aria-pressed={favourite === w.id}
								title="Favourite"
								onclick={() => star(w.id)}
							>
								<svg width="16" height="16" viewBox="0 0 16 16" fill={favourite === w.id ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
									<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" />
								</svg>
							</button>
							<!-- A warband opens as its cards; one without fighters has none yet and
							     opens where they are recruited. -->
							<a
								class="min-w-0 flex-1"
								href={w.fighters.length
									? resolve('/cards') + `?id=${w.id}`
									: resolve('/build') + `?id=${w.id}&step=fighters`}
							>
								<span class="block truncate text-base font-semibold text-zinc-200">{s.title}</span>
								<span class="block truncate text-zinc-400">{s.label}</span>
								<!-- Short labels on a phone, and a break between the figures, never inside one. -->
								{#if s.values.length}
									<span class="block text-zinc-400">
										{#each s.values as value, i (i)}
											<span class="whitespace-nowrap"
												><span class="hidden sm:inline">{value.label}</span><span class="sm:hidden" aria-hidden="true">{value.short}</span
												><span class="sr-only sm:hidden">{value.label}</span>
												{value.value}{i < s.values.length - 1 ? ' •' : ''}</span
											>{' '}
										{/each}
									</span>
								{/if}
								<span class="block text-zinc-400">{[s.fighters, s.cost].filter(Boolean).join(' · ')}</span>
								<!-- Only what still needs doing takes a colour; the row's own is its deck's. -->
								{#if s.status === 'valid' || s.status === 'disbanded'}
									<span class="block text-zinc-400">{s.status}</span>
								{:else}
									<span class="block" style="color: var(--ui-warn-text)">{s.status === 'excess' ? 'over its limits' : 'not valid yet'}</span>
								{/if}
							</a>
							<!-- What can be done with the warband is behind one button, so the summary keeps
							     most of the row's width. It reaches to the row's edges like the star. -->
							<button
								type="button"
								class="-my-3 -mr-3 flex w-11 shrink-0 items-center justify-center self-stretch rounded-r-md border-l border-zinc-700 text-zinc-400 transition hover:bg-zinc-700 hover:text-white focus-visible:bg-zinc-700 focus-visible:text-white"
								aria-label="Actions for {s.title}"
								aria-haspopup="dialog"
								title="Actions"
								onclick={(event) => openActions(w.id, event.currentTarget)}
							>
								<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
									<circle cx="3" cy="8" r="1.5" />
									<circle cx="8" cy="8" r="1.5" />
									<circle cx="13" cy="8" r="1.5" />
								</svg>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</main>
</div>

<svelte:window
	onkeydown={(event) => {
		if (event.key !== 'Escape') return;
		if (condemned) cancel();
		else if (candidate) candidate = null;
		else if (presented) closeShow();
		else if (acting) closeActions();
	}}
/>

{#if acting}
	{@const s = summary(acting)}
	<div class="sheet-backdrop">
		<div class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="actions-title">
			<h2 id="actions-title">{s.title}</h2>
			<p class="count">{s.label} · {s.fighters}</p>
			<!-- Labels, not icons; where an action cannot be taken, its button says why. -->
			<div class="sheet-actions stacked">
				<a class="btn" href={resolve('/build') + `?id=${acting}&step=finish`} use:focusOnMount>Edit</a>
				<button type="button" class="btn" disabled={!s.known || s.status === 'disbanded'} onclick={showToOpponent}>
					Show to opponent{!s.known ? ' – unknown game' : s.status === 'disbanded' ? ' – disbanded' : ''}
				</button>
				<button type="button" class="btn" disabled={!s.known} onclick={() => act(exportRoster)}>
					Roster PDF{s.known ? '' : ' – unknown game'}
				</button>
				<button type="button" class="btn" onclick={() => act(exportWarband)}>Export as JSON</button>
			</div>
			<div class="sheet-actions stacked border-t border-zinc-700 pt-3.5">
				<button type="button" class="btn danger" onclick={askFromActions}>Delete</button>
				<button type="button" class="btn" onclick={closeActions}>Cancel</button>
			</div>
		</div>
	</div>
{/if}

{#if presented}
	<ShowToOpponent warband={presented.warband} title={presented.title} onclose={closeShow} />
{/if}

{#if condemned}
	{@const s = summary(condemned)}
	<div class="sheet-backdrop">
		<div class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="delete-title">
			<h2 id="delete-title">Delete {s.title}?</h2>
			<p class="count">{s.label} · {s.fighters}</p>
			<p class="notice danger">
				<strong>This cannot be undone.</strong> The warband is stored on this device only. Export it
				first to keep a copy; the battle it is in and the photos of its fighters are not part of the
				export.
			</p>
			{#if sheetNote}
				<p class="sheet-note" class:error={sheetNote.error}>{sheetNote.text}</p>
			{/if}
			<!-- One above the other at full width: "Export and delete" does not fit
			     a third of a phone. The way out stays at the foot. -->
			<div class="sheet-actions stacked">
				<button type="button" class="btn" disabled={exporting} onclick={exportAndDelete}>Export and delete</button>
				<button type="button" class="btn danger" disabled={exporting} onclick={() => condemned && remove(condemned, false)}>Delete</button>
				<button type="button" class="btn" disabled={exporting} onclick={cancel} use:focusOnMount>Cancel</button>
			</div>
		</div>
	</div>
{/if}

{#if candidate}
	{@const v = candidate.verdict}
	<!-- As the Warband Deck asks: only the ordinary case may feel ordinary;
	     anything that could lose a newer state asks to be overwritten anyway. -->
	{@const harmless = v.kind === 'new' || v.kind === 'newer' || v.kind === 'same'}
	<div class="sheet-backdrop">
		<div class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="import-title">
			<h2 id="import-title">{candidate.title}</h2>
			<p class="count">{candidate.label} · {candidate.warband.fighters.length} {candidate.warband.fighters.length === 1 ? 'fighter' : 'fighters'}</p>
			{#if v.kind === 'new'}
				<p class="notice">New warband. Will be added.</p>
			{:else if v.kind === 'same'}
				<p class="notice">Same state as stored here. Importing changes nothing.</p>
			{:else if v.kind === 'newer'}
				<p class="notice">
					Newer than the stored state: changed {when(v.incoming)}, stored here {when(v.stored)}.
				</p>
			{:else if v.kind === 'older'}
				<p class="notice danger">
					<strong>This file is older.</strong> It was changed {when(v.incoming)}, what is stored here
					{when(v.stored)}. Importing overwrites the newer state, and photos of fighters the file does not
					have are removed.
				</p>
			{:else}
				<p class="notice danger">
					<strong>Cannot tell which is newer.</strong> This warband is already here, and not both states
					say when they last changed. Importing overwrites what is stored here, and photos of fighters
					the file does not have are removed.
				</p>
			{/if}
			{#if candidate.hints.length}
				<!-- Another app's file: what it brought that has no place here, and where it went. -->
				<ul class="notice mt-2 list-disc pl-7">
					{#each candidate.hints as hint (hint)}<li>{hint}</li>{/each}
				</ul>
			{/if}
			{#if candidate.excess.length}
				<!-- Amber, not red: nothing is lost by it, there is something to do. -->
				<p class="notice mt-2" style="background: var(--ui-warn-bg); border-color: var(--ui-warn-border); color: var(--ui-warn-text)">
					<strong>This warband goes past its limits here:</strong>
					<!-- Each fighter's gear reports on its own, so the same line comes many times; three distinct ones say enough. -->
					{candidate.excess.slice(0, 3).join(' ')}{#if candidate.excess.length > 3}{' '}And {candidate.excess.length - 3} more.{/if}
					It is imported as it is; fix it in the builder.
				</p>
			{/if}
			<div class="sheet-actions stacked">
				<button type="button" class={harmless ? 'btn' : 'btn danger'} disabled={v.kind === 'same'} onclick={confirmImport}>
					{harmless ? 'Import' : 'Overwrite anyway'}
				</button>
				<button type="button" class="btn" onclick={() => (candidate = null)} use:focusOnMount>Cancel</button>
			</div>
		</div>
	</div>
{/if}

<!-- At the foot, in the look of the sheet above, but without its backdrop: the
     page stays usable. Never beside an open sheet – that one speaks for itself.
     Tapped, it goes. -->
{#if message && !acting && !presented && !condemned && !candidate}
	<div class="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-3" style="padding-bottom: calc(12px + env(safe-area-inset-bottom))">
		<button type="button" class="bottom-sheet message pointer-events-auto" class:error={message.error} onclick={() => notify(null)}>
			{message.text}
		</button>
	</div>
{/if}

<!-- Outside the blocks above, so it is in the page before anything is said. -->
<p class="sr-only" role="status">{(condemned ? sheetNote?.text : message?.text) ?? ''}</p>

<style>
	.sheet-actions.stacked {
		flex-direction: column;
	}

	.sheet-actions .btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.sheet-note {
		margin: 12px 0 0;
		font-size: 15px;
		line-height: 1.45;
		color: var(--ui-text-muted);
	}

	.sheet-note.error,
	.message.error {
		color: var(--ui-danger-text);
	}

	.message {
		text-align: left;
		font-size: 15px;
		line-height: 1.45;
	}

	.message.error {
		border-color: var(--ui-danger);
	}
</style>
