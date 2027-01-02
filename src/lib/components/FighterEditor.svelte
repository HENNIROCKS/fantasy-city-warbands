<script lang="ts">
	import RichText from '$lib/components/RichText.svelte';
	import type { ActiveEffect } from '$lib/core/effects';
	import type { Faction, FighterChoice, FighterInstance, GameSystem, Issue, Wargear, WargearKind } from '$lib/core/types';
	import { fighterCost, fighterName, formatStat, neverCarried, pickOf, profileOf, withOpened } from '$lib/core/warband';
	import { tick } from 'svelte';

	let {
		instance,
		game,
		faction,
		upgrades = [],
		effects,
		issues,
		blocked,
		pickBlocked,
		paid,
		dead,
		rarity,
		closed,
		onsearch,
		onbuy,
		onremove,
		removeBlocked = null,
		onduplicate,
		duplicateBlocked = null
	}: {
		instance: FighterInstance;
		game: GameSystem;
		faction: Faction;
		/** The warband's stronghold upgrades, by id, for the wargear they open to the fighter. */
		upgrades?: string[];
		/** What the warband's picks change, such as a cheaper fighter or a raised characteristic. */
		effects: ActiveEffect[];
		/** Only the issues that belong to this fighter. */
		issues: Issue[];
		/** What would stop this fighter from being given a piece of wargear, or null. */
		blocked: (wargearId: string) => Issue | null;
		/** What would stop its own choice from being changed to these picks, such as a mutation over the budget, or null. */
		pickBlocked: (picks: string[]) => Issue | null;
		/**
		 * What the fighter carried when the builder was opened on a warband that
		 * has fought, so is paid for: it is dismissed and stashed on the back of
		 * its card, not taken back here at its full price. Null for a fighter that
		 * can still be taken back whole.
		 */
		paid: string[] | null;
		/** Whether it is a dead leader still on the roster, which leaves once another fighter takes the lead. */
		dead: boolean;
		/**
		 * Where a piece marked `found` is looked for at the table between battles,
		 * as Wyrdcry's rarity roll: who may still search, the score a party of so
		 * many needs, how many found copies of a piece are left, and the sides of
		 * the die a single-use piece rolls for its copies. Null where it is only asked about.
		 */
		rarity: {
			searchers: { instanceId: string; name: string }[];
			target: (party: number) => number;
			left: (wargearId: string) => number | null;
			singleUse: number;
		} | null;
		/** Whether the warband builds no more, as a disbanded one: its wargear is not offered, its choice not changed. */
		closed: boolean;
		/** Writes a search: the piece, who searched and helped, and how many copies were found – none where it failed. */
		onsearch: (wargearId: string, party: string[], copies: number) => void;
		/** Counts copies of a found piece bought, or put down again – a negative `change`. */
		onbuy: (wargearId: string, change: number) => void;
		onremove: () => void;
		/** What would stop this fighter from being removed, such as the GOBLINs it leaves without enough ORCs; null where nothing. */
		removeBlocked?: Issue | null;
		/** Recruits another of its type, picking and carrying what it does. */
		onduplicate: () => void;
		/** What would stop that recruit, such as the fighter's limit or the gold; null where nothing. */
		duplicateBlocked?: Issue | null;
	} = $props();

	const KINDS: { kind: WargearKind; label: string }[] = [
		{ kind: 'melee', label: 'Melee weapons' },
		{ kind: 'ranged', label: 'Ranged weapons' },
		{ kind: 'armour', label: 'Armour' },
		{ kind: 'item', label: 'Items' }
	];

	/* With what the stronghold opens to it, such as the Armourer's Full-plate for a henchman. */
	const fighter = $derived.by(() => {
		const type = faction.fighters.find((f) => f.id === instance.fighterId);
		return type ? withOpened({ upgrades }, game, faction, type) : undefined;
	});
	const label = $derived(fighterName(instance, faction));
	/* An open choice or roll says so under its own buttons. */
	const listed = $derived(issues.filter((i) => (i.code !== 'fighter-choice' && i.code !== 'start-roll') || i.kind === 'excess'));
	/* A counter that starts from a roll at the table, as Black Death City's experience: asked
	   while the fighter can still be taken back whole, and after that only while it is open. */
	const start = $derived(fighter ? (game.campaign?.start?.(fighter, faction) ?? null) : null);
	const started = $derived(start ? instance.tally?.[start.key] : undefined);
	const startOpen = $derived(!!start && started === undefined);
	const profile = $derived(fighter ? profileOf(instance, fighter, effects) : undefined);

	function nameOf(id: string): string {
		return faction.wargear.find((w) => w.id === id)?.name ?? id;
	}

	function costOf(id: string): number {
		return faction.wargear.find((w) => w.id === id)?.cost ?? 0;
	}

	const foundOnly = (id: string) => !!faction.wargear.find((w) => w.id === id)?.foundOnly;

	/* The wargear on offer opens below the list as a checklist, each piece ticked where the fighter carries it. */
	let adding = $state(false);

	const countOf = (id: string) => instance.wargear.filter((w) => w === id).length;
	/* Copies are alike, so any copy beyond those paid for can be put down. */
	const paidOf = (id: string) => paid?.filter((w) => w === id).length ?? 0;

	/* What the fighter could never take is no choice and stays out of the list,
	   unless an older warband carries it and it has to be put down. */
	const never = $derived(fighter ? neverCarried(fighter, faction, game) : new Map<string, string>());

	/** `HERO only: Handgun, Blunderbuss` per reason, or the count where the names would run long. */
	function hints(ids: string[]): string[] {
		const byReason = new Map<string, string[]>();
		for (const id of ids) byReason.set(never.get(id)!, [...(byReason.get(never.get(id)!) ?? []), nameOf(id)]);
		return [...byReason].map(([reason, names]) => `${reason}: ${names.length > 3 ? `${names.length} more` : names.join(', ')}`);
	}

	/* The groups of the list: a piece under its kind, unless it has a heading of
	   its own, such as Wyrdcry's Trading Post – those after the kinds, in the
	   order the faction lists them. */
	const groups = $derived.by(() => {
		if (!fighter) return [];
		/* What is only found, such as a magic item, is never bought: it stands only where the fighter bears it, ticked and locked. */
		const sold = faction.wargear.filter((w) => fighter.wargear.includes(w.id) && (!w.foundOnly || countOf(w.id) > 0));
		const own = [...new Set(sold.flatMap((w) => (w.group ? [w.group] : [])))];
		return [
			...KINDS.map(({ kind, label }) => ({ label, sold: sold.filter((w) => w.kind === kind && !w.group) })),
			...own.map((label) => ({ label, sold: sold.filter((w) => w.group === label) }))
		].filter((g) => g.sold.length);
	});

	/* A piece found only at the table, by a Rarity roll, is asked about on the
	   first tap, as the Warband Deck asks before it sells one – unless copies
	   found since the battle are still to buy. Where the game keeps the roll,
	   the question picks who searches, and a single-use piece found asks what
	   the die brought. */
	let finding = $state<string | null>(null);
	let party = $state<string[]>([]);
	let rolling = $state(false);

	/** Whether a found piece is none of the warband's yet, so ticking it asks first. */
	const asks = (id: string) => !!faction.wargear.find((w) => w.id === id)?.found && !(rarity?.left(id) ?? 0);

	/* Ticking takes one; unticking puts down every copy. */
	function toggle(id: string, event?: Event) {
		if (!countOf(id) && asks(id) && finding !== id) {
			if (event?.currentTarget instanceof HTMLInputElement) event.currentTarget.checked = false;
			finding = id;
			party = [];
			rolling = false;
			return;
		}
		finding = null;
		if (countOf(id)) {
			onbuy(id, -countOf(id));
			instance.wargear = instance.wargear.filter((w) => w !== id);
		} else {
			onbuy(id, 1);
			instance.wargear.push(id);
		}
	}

	/* Not found, or not looked for: back to the row it was asked about. */
	async function notFound(id: string) {
		finding = null;
		await tick();
		document.getElementById(checkId(id))?.focus();
	}

	/* A search written down: the party used up until the next battle, and the
	   piece bought where it was found; either way back to its row. */
	async function searched(id: string, copies: number) {
		onsearch(id, party, copies);
		if (copies) toggle(id);
		await notFound(id);
	}

	function found(id: string) {
		if (faction.wargear.find((w) => w.id === id)?.singleUse && rarity!.singleUse > 1) rolling = true;
		else searched(id, 1);
	}

	const checkId = (id: string) => `wargear-${instance.instanceId}-${id}`;

	/* What a piece does, read before it is bought: a tap on its name opens it, as
	   a Heroic Talent opens on the back of a card, one row at a time; only the
	   checkbox buys. */
	let reading = $state<string | null>(null);

	const readable = (w: Wargear) => !!(w.text || w.profile || w.rules?.length);

	/** `Range 1" · Attacks 3 · Damage 2/4`, in the order the game prints a weapon. */
	const profileLine = (w: Wargear) =>
		game.weaponStats
			.filter((s) => w.profile?.[s.key])
			.map((s) => `${s.label} ${w.profile![s.key]}`)
			.join(' · ');

	/** What the second copy is for, as the game names it: ` – dual wield`, ` – a pair`. */
	const pairFor = (w: Wargear) =>
		w.kind === 'melee' && game.weaponAdjustments?.(w, 2, [w], faction, []).length ? ' – dual wield' : w.kind === 'ranged' ? ' – a pair' : '';

	/* A second of the same piece, where the game's carrying rules allow one: two
	   swords to dual wield, a pair of pistols. */
	function pair(id: string) {
		if (countOf(id) > 1) instance.wargear.splice(instance.wargear.lastIndexOf(id), 1);
		else instance.wargear.push(id);
	}

	/* A rolled option is rolled at the table, so the first tap asks whether it
	   was – as the Warband Deck asks for the Rarity roll before a rare piece. */
	let asking = $state<string | null>(null);

	/** `21-23` as the rules print a range of results. */
	const roll = (id: string) => id.replace('-', '–');

	/** The picks made under one of the fighter's choices. */
	const pickedUnder = (choice: FighterChoice) => (instance.picks ?? []).filter((p) => choice.options.some((o) => o.id === p));

	/* Once a choice is full, its oldest pick makes room, so a pick of one is swapped in a single tap. */
	function nextPicks(id: string, choice: FighterChoice): string[] {
		const picks = instance.picks ?? [];
		if (picks.includes(id)) return picks.filter((p) => p !== id);
		const mine = pickedUnder(choice);
		if (fighter && mine.length < pickOf(choice, instance, fighter)) return [...picks, id];
		return [...picks.filter((p) => p !== mine[0]), id];
	}

	async function choose(id: string, choice: FighterChoice) {
		const picks = instance.picks ?? [];
		if (choice.roll && asking !== id && !picks.includes(id)) {
			asking = id;
			return;
		}
		asking = null;
		instance.picks = nextPicks(id, choice);
		await tick();
		document.getElementById(optionId(id))?.focus();
	}

	/* One mana point more or less under a `repeat` choice; a minus takes out the last one picked of that option. */
	async function step(id: string, by: 1 | -1) {
		const picks = instance.picks ?? [];
		instance.picks = by > 0 ? [...picks, id] : picks.filter((_, i) => i !== picks.lastIndexOf(id));
		await tick();
		/* The button just tapped may be locked now: the other of the row takes the focus. */
		const tapped = document.getElementById(`${optionId(id)}-${by > 0 ? 'up' : 'down'}`) as HTMLButtonElement | null;
		const other = document.getElementById(`${optionId(id)}-${by > 0 ? 'down' : 'up'}`) as HTMLButtonElement | null;
		(tapped && !tapped.disabled ? tapped : other)?.focus();
	}

	/* Not rolled: back to the row it was asked about. */
	async function notRolled(id: string) {
		asking = null;
		await tick();
		document.getElementById(optionId(id))?.focus();
	}

	function rolled(n: number) {
		if (start) instance.tally = { ...instance.tally, [start.key]: start.base + n };
	}

	const optionId = (id: string) => `pick-${instance.instanceId}-${id}`;

	function focusOnMount(node: HTMLElement, on = true) {
		if (on) node.focus();
	}
</script>

<article id="fighter-{instance.instanceId}" class="scroll-mt-20 space-y-3 rounded-md border border-zinc-700 bg-zinc-800 p-3">
	<!-- The name takes the full width, so the placeholder fits a long fighter type. -->
	<div>
		<input
			id="fighter-name-{instance.instanceId}"
			class="field-input h-11 scroll-mt-28 font-semibold placeholder:font-normal"
			bind:value={instance.name}
			placeholder="Name your {fighter?.name ?? instance.fighterId}"
			aria-label="Fighter name"
		/>
		<!-- Where two reasons leave the type too little room, the actions move under it. -->
		<div class="mt-1 flex flex-wrap items-center justify-between gap-x-2">
			<p class="text-zinc-400">
				{fighter?.name ?? instance.fighterId} · {fighterCost(instance, faction, effects)}&nbsp;{game.currency}
			</p>
			<!-- A blocked action says why in place of its icon. -->
			<div class="ml-auto flex shrink-0 items-center">
				{#if !closed}
					<button
						type="button"
						class="flex min-h-11 min-w-11 items-center justify-center rounded px-3 text-zinc-400 transition hover:bg-zinc-700 hover:text-white focus-visible:bg-zinc-700 focus-visible:text-white disabled:pointer-events-none"
						aria-label={duplicateBlocked ? `Duplicate ${label}: ${duplicateBlocked.message}` : `Duplicate ${label}`}
						title="Duplicate"
						disabled={duplicateBlocked !== null}
						onclick={onduplicate}
					>
						{#if duplicateBlocked}
							<span class="font-semibold" style="color: var(--ui-warn-text)">{duplicateBlocked.short}</span>
						{:else}
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<rect x="5.5" y="5.5" width="8" height="8" rx="1" />
								<path d="M10.5 2.5h-7a1 1 0 0 0-1 1v7" />
							</svg>
						{/if}
					</button>
				{/if}
				{#if !paid}
					<button
						type="button"
						class="flex min-h-11 min-w-11 items-center justify-center rounded px-3 text-zinc-400 transition hover:bg-zinc-700 hover:text-white focus-visible:bg-zinc-700 focus-visible:text-white disabled:pointer-events-none"
						aria-label={removeBlocked ? `Remove ${label}: ${removeBlocked.message}` : `Remove ${label}`}
						title="Remove"
						disabled={removeBlocked !== null}
						onclick={onremove}
					>
						{#if removeBlocked}
							<span class="font-semibold" style="color: var(--ui-warn-text)">{removeBlocked.short}</span>
						{:else}
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="2.5" y1="4" x2="13.5" y2="4" />
								<path d="M6 4V2.5h4V4" />
								<path d="M4 4l.8 9.5h6.4L12 4" />
							</svg>
						{/if}
					</button>
				{/if}
			</div>
		</div>
	</div>

	{#if fighter}
		<div class="grid gap-1 text-center" style="grid-template-columns: repeat({game.stats.length}, minmax(0, 1fr))">
			{#each game.stats as stat (stat.key)}
				<div>
					<span class="sublabel truncate">
						{#if stat.short}
							<abbr class="no-underline sm:hidden" title={stat.label}>{stat.short}</abbr><span class="hidden sm:inline"
								>{stat.label}</span
							>
						{:else}
							{stat.label}
						{/if}
					</span>
					<span class="block rounded bg-zinc-900 py-1 font-semibold text-zinc-200">
						{formatStat(stat, profile?.[stat.key])}
					</span>
				</div>
			{/each}
		</div>

		{#if fighter.rules.length}
			<details class="accordion">
				<summary class="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-zinc-400">
					{fighter.rules.map((r) => r.name).join(', ')}
				</summary>
				{#each fighter.rules as rule (rule.name)}
					<div class="mt-2 text-zinc-300">
						<strong>{rule.name}</strong>
						<RichText text={rule.text} />
					</div>
				{/each}
			</details>
		{/if}

		{#each fighter.choices ?? [] as choice, c (c)}
			{@const picks = instance.picks ?? []}
			{@const mine = pickedUnder(choice)}
			{@const pick = pickOf(choice, instance, fighter)}
			<!-- A pick with a price is paid for once the warband has fought, as its wargear is. -->
			{@const settled = !!paid && choice.options.some((o) => o.cost)}
			<section>
				<p class="sublabel">{choice.source ?? choice.roll ?? (pick ? 'Choose' : 'Given')}{pick ? ` · ${mine.length} / ${pick}` : ''}</p>
				<div class="mb-2 text-zinc-400"><RichText text={choice.prompt} /></div>
				{#if settled && !closed}
					<p class="mb-2 text-zinc-400">Paid for: it stays as picked.</p>
				{/if}
				<!-- A characteristic needs no explaining, so two fit a row; a spell or a
				     row of a table is a paragraph, read before it is picked. -->
				<div class="grid gap-2 {choice.options.every((o) => !o.text) && !choice.repeat ? 'grid-cols-2' : ''}">
					{#each choice.options as option, i (option.id)}
						<!-- Where the options come from several tables, each table under its name. -->
						{#if option.group && option.group !== choice.options[i - 1]?.group}
							<p class="sublabel {i ? 'mt-2' : ''}">{option.group}</p>
						{/if}
						{#if asking === option.id}
							<!-- On the option's own surface, so the buttons stand out from it as they do in a sheet. -->
							<div
								class="rounded-md border p-3"
								style="background: var(--ui-surface); border-color: var(--ui-border)"
								role="group"
								aria-labelledby="ask-{instance.instanceId}"
							>
								<p id="ask-{instance.instanceId}" class="font-semibold">Rolled {roll(option.id)} on the {choice.roll}?</p>
								<div class="sheet-actions">
									<button type="button" class="btn" onclick={() => notRolled(option.id)}>Not rolled</button>
									<button type="button" class="btn" onclick={() => choose(option.id, choice)} use:focusOnMount>Take it</button>
								</div>
							</div>
						{:else if choice.repeat}
							{@const count = picks.filter((p) => p === option.id).length}
							<!-- A point more only while the choice has room, a point less while the option has one. -->
							<div class="flex items-center justify-between gap-2">
								<span class="font-semibold">{option.name}</span>
								<span class="flex items-center gap-2">
									<button
										type="button"
										id="{optionId(option.id)}-down"
										class="btn"
										aria-label="One {option.name} point less"
										disabled={closed || settled || !count}
										onclick={() => step(option.id, -1)}>−</button
									>
									<span class="w-6 text-center font-semibold" aria-live="polite">{count}</span>
									<button
										type="button"
										id="{optionId(option.id)}-up"
										class="btn"
										aria-label="One {option.name} point more"
										disabled={closed || settled || mine.length >= pick}
										onclick={() => step(option.id, 1)}>+</button
									>
								</span>
							</div>
						{:else}
							<!-- What the fighter has from recruitment stands pressed, and is not one of its picks. -->
							{@const given = !!choice.given?.includes(option.id)}
							<!-- Taking a pick out is stopped where it breaks a limit the warband kept: a choice over its count, as Studious does with its spell, a trait that needs the element, a purse that shrinks below what is spent. A limit it breaks already may be worked off. -->
							{@const probe = given ? null : pickBlocked(nextPicks(option.id, choice))}
							{@const block = picks.includes(option.id) && !['fighter-choice', 'option-only', 'over-budget'].includes(probe?.code ?? '') ? null : probe}
							<button
								type="button"
								id={optionId(option.id)}
								class="choice"
								aria-pressed={given || picks.includes(option.id)}
								disabled={closed || settled || given || !!block}
								onclick={() => choose(option.id, choice)}
							>
								<span class="block font-semibold"
									>{choice.roll ? `${roll(option.id)} ${option.name}` : option.name}{#if option.type}<span
											class="font-normal text-zinc-400">{' · '}{option.type[0].toUpperCase() + option.type.slice(1)}</span
										>{/if}{#if option.cost}<span class="font-normal text-zinc-400">{' · '}+{option.cost}&nbsp;{game.currency}</span>{/if}</span
								>
								{#if option.text}<span class="block text-zinc-400"><RichText text={option.text} /></span>{/if}
								{#if given}
									<span class="mt-1 block text-zinc-400">Given on recruitment</span>
								{/if}
								{#if block && !settled}
									<span class="mt-1 block font-semibold" style="color: var(--ui-warn-text)">{block.short}</span>
								{/if}
							</button>
						{/if}
					{/each}
				</div>
				{#if mine.length < pick && !choice.optional}
					<p class="mt-2 font-semibold" style="color: var(--ui-warn-text)">Pick {pick} to carry on.</p>
				{/if}
			</section>
		{/each}

		{#if start && (paid === null || startOpen)}
			{@const label = game.campaign?.fighter.find((c) => c.key === start.key)?.label.toLowerCase() ?? start.key}
			<section>
				<p class="sublabel" id="start-{instance.instanceId}">
					Starting {label} · {start.base ? `${start.base}+` : ''}d{start.die}{#if started !== undefined}{` = ${started}`}{/if}
				</p>
				<p class="mb-2 text-zinc-400">The d{start.die} rolled when it was recruited.</p>
				<div class="grid grid-cols-6 gap-2" role="group" aria-labelledby="start-{instance.instanceId}">
					{#each Array.from({ length: start.die }, (_, i) => i + 1) as n (n)}
						<button
							type="button"
							class="choice text-center font-semibold"
							aria-pressed={started === start.base + n}
							disabled={closed}
							onclick={() => rolled(n)}>{n}</button
						>
					{/each}
				</div>
				{#if startOpen}
					<p class="mt-2 font-semibold" style="color: var(--ui-warn-text)">Enter the roll to carry on.</p>
				{/if}
			</section>
		{/if}

		<div>
			{#if fighter.gear.length || instance.wargear.length}
				<ul class="space-y-2">
					{#each fighter.gear as id (id)}
						<li class="wargear-row">
							<span class="wargear-cell wargear-fixed">{nameOf(id)}</span>
							<span class="wargear-cell wargear-fixed wargear-cost">always</span>
							<span></span>
						</li>
					{/each}
					{#each instance.wargear as id, index (index)}
						<!-- What is only found was never paid for, and goes back to the stash on the back of the card, not away. -->
						{@const onlyFound = foundOnly(id)}
						<li class="wargear-row">
							<span class="wargear-cell">{nameOf(id)}</span>
							<span class="wargear-cell wargear-cost">{#if onlyFound}found{:else}{costOf(id)}&nbsp;{game.currency}{/if}</span>
							{#if !onlyFound && countOf(id) > paidOf(id)}
								<button
									type="button"
									class="wargear-remove"
									aria-label="Remove {nameOf(id)} from {label}"
									onclick={() => instance.wargear.splice(index, 1)}><span aria-hidden="true">×</span></button
								>
							{:else}
								<span></span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			{#if fighter.wargear.length && !closed}
				<button
					type="button"
					class="wargear-add {fighter.gear.length || instance.wargear.length ? 'mt-2' : ''}"
					aria-expanded={adding}
					aria-controls={adding ? `wargear-${instance.instanceId}` : undefined}
					onclick={() => {
						adding = !adding;
						finding = null;
						reading = null;
					}}>{adding ? 'Done' : instance.wargear.length ? 'Change wargear' : '+ Add wargear'}</button
				>
				{#if adding}
					<div id="wargear-{instance.instanceId}" class="mt-3 space-y-3">
						{#each groups as { label: group, sold } (group)}
							{@const options = sold.filter((w) => !never.has(w.id) || countOf(w.id))}
							{@const left = sold.filter((w) => !options.includes(w)).map((w) => w.id)}
							{#if sold.length}
								<fieldset>
									<legend class="sublabel">{group}</legend>
									<!-- One to a row, as the Warband Deck offers wargear, with the reason a
									     piece cannot be taken under its name. A ticked piece can be put
									     down unless the warband already paid for it; an unticked one is
									     refused for what it would break. -->
									{#if options.length}<ul class="checklist">
										{#each options as w (w.id)}
											{@const count = countOf(w.id)}
											{@const left = rarity?.left(w.id) ?? null}
											{@const refused = count ? null : blocked(w.id)}
											<!-- Every copy found is bought, but another search may find more. -->
											{@const block = refused?.code === 'wargear-unfound' && left === 0 && rarity?.searchers.length ? null : refused}
											{@const spent = !count && !!w.found && !!rarity && !left && !rarity.searchers.length}
											{@const kept = paidOf(w.id)}
											{@const onlyFound = !!w.foundOnly}
											{@const locked = !!block || kept > 0 || spent || onlyFound}
											<li class="check-row">
												<label class="check-box">
													<input
														id={checkId(w.id)}
														type="checkbox"
														class="h-4 w-4 shrink-0 rounded accent-[#16754A]"
														checked={count > 0}
														disabled={locked}
														aria-label="Buy {w.name}"
														onchange={(event) => toggle(w.id, event)}
													/>
												</label>
												<button
													type="button"
													class="check-open"
													class:locked
													aria-expanded={reading === w.id}
													aria-controls={reading === w.id ? `read-${checkId(w.id)}` : undefined}
													disabled={!readable(w)}
													onclick={() => (reading = reading === w.id ? null : w.id)}
												>
													<span class="check-name">{w.name}</span>
													<span class="check-cost">{#if onlyFound}found{:else}{Math.max(count, 1) * w.cost}&nbsp;{game.currency}{/if}</span>
												</button>
												{#if block}<span class="check-why">{block.short}</span>
												{:else if onlyFound}<span class="check-why">Found – to the stash on its card</span>
												{:else if kept}<span class="check-why">Paid for – to the stash on its card</span>
												{:else if spent}<span class="check-why">Rare – every {game.rarity?.keyword.toUpperCase()} has searched</span>
												{:else if left}<span class="check-why">Found – {left} left</span>
												{:else if w.found && !count}<span class="check-why">Rare – {w.found} first</span>{/if}
												{#if !onlyFound && (count > 1 || (count === 1 && !blocked(w.id)))}
													<div class="check-second">
														<button type="button" aria-pressed={count > 1} disabled={count > 1 && kept >= count} onclick={() => pair(w.id)}>
															<span>{count > 1 ? '✓' : '+'} Two<span class="sr-only"> {w.name}</span>{pairFor(w)}</span>
															<span class="check-cost">+{w.cost}&nbsp;{game.currency}</span>
														</button>
													</div>
												{/if}
												{#if reading === w.id}
													<div id="read-{checkId(w.id)}" class="check-detail">
														{#if w.profile}<p>{profileLine(w)}</p>{/if}
														{#if w.text}<RichText text={w.text} />{/if}
														{#each w.rules ?? [] as rule, i (i)}
															<div><strong>{rule.name}</strong><RichText text={rule.text} /></div>
														{/each}
													</div>
												{/if}
												{#if finding === w.id}
													<!-- On the row's own surface, as the question for a rolled option. -->
													<div class="check-ask" role="group" aria-labelledby="find-{checkId(w.id)}">
														{#if !rarity}
															<p id="find-{checkId(w.id)}" class="font-semibold">Found {w.name} with {w.found}?</p>
															<div class="sheet-actions">
																<button type="button" class="btn" onclick={() => notFound(w.id)}>Not found</button>
																<button type="button" class="btn" onclick={() => toggle(w.id)} use:focusOnMount
																	>Found – buy for {w.cost}&nbsp;{game.currency}</button
																>
															</div>
														{:else if rolling}
															<p id="find-{checkId(w.id)}" class="font-semibold">How many did the d{rarity.singleUse} bring?</p>
															<div class="sheet-actions">
																{#each Array.from({ length: rarity.singleUse }, (_, i) => i + 1) as copies (copies)}
																	<button type="button" class="btn" onclick={() => searched(w.id, copies)} use:focusOnMount={copies === 1}
																		>{copies}</button
																	>
																{/each}
															</div>
														{:else}
															{@const keyword = game.rarity?.keyword.toUpperCase()}
															<p id="find-{checkId(w.id)}" class="font-semibold">Who looks for {w.name}?</p>
															<p class="text-zinc-400">Each {keyword} beyond the first adds 1 to the roll.</p>
															<div class="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Search party">
																{#each rarity.searchers as searcher, i (searcher.instanceId)}
																	<button
																		type="button"
																		class="choice"
																		use:focusOnMount={i === 0}
																		aria-pressed={party.includes(searcher.instanceId)}
																		onclick={() =>
																			(party = party.includes(searcher.instanceId)
																				? party.filter((p) => p !== searcher.instanceId)
																				: [...party, searcher.instanceId])}>{searcher.name}</button
																	>
																{/each}
															</div>
															<p class="mt-2 font-semibold">
																{party.length ? `Roll ${rarity.target(party.length)}+ – a 1 always fails.` : `Pick the ${keyword} who searches.`}
															</p>
															<div class="sheet-actions">
																<button type="button" class="btn" disabled={!party.length} onclick={() => searched(w.id, 0)}>Not found</button>
																<button type="button" class="btn" disabled={!party.length} onclick={() => found(w.id)}>Found</button>
															</div>
															<!-- Not rolled: nothing is used up. -->
															<button
																type="button"
																class="-ml-3 mt-2 min-h-11 rounded px-3 text-zinc-400 transition hover:bg-zinc-700 hover:text-white focus-visible:bg-zinc-700 focus-visible:text-white"
																onclick={() => notFound(w.id)}>Cancel</button
															>
														{/if}
													</div>
												{/if}
											</li>
										{/each}
									</ul>{/if}
									{#each hints(left) as hint (hint)}
										<p class="check-hint">{hint}</p>
									{/each}
								</fieldset>
							{/if}
						{/each}
					</div>
				{/if}
			{:else if fighter.unequipped}
				<p class="text-zinc-400 {fighter.gear.length ? 'mt-2' : ''}">{fighter.unequipped}.</p>
			{/if}
		</div>
	{/if}

	{#if dead}
		<p class="text-zinc-400">
			Dead – it leaves the roster once a {game.succession?.keyword.toUpperCase() ?? 'fighter'} takes the lead on the back of that fighter's card, its
			equipment to the stash on a 3+.
		</p>
	{:else if paid && !closed}
		<p class="text-zinc-400">Paid for – dismiss it, or put what it carries in the stash, on the back of its card.</p>
	{/if}

	{#if listed.length}
		<ul style="color: var(--ui-warn-text)">
			{#each listed as issue, i (i)}
				<li>{issue.message}</li>
			{/each}
		</ul>
	{/if}
</article>
