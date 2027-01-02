/**
 * Creating and changing a warband, the same for every game. A warband only
 * stores ids; costs and names are looked up from its faction.
 */

import { LEADER, pickedStats, recruitCost, type ActiveEffect } from './effects';
import type { Advance, Faction, Fighter, FighterChoice, FighterChoiceOption, FighterInstance, GameSystem, Span, StatDef, Warband } from './types';

/** Where a faction's rules come from, as the app labels it, in the order factions are listed. */
export const ORIGIN_LABEL: Record<Faction['origin'], string> = { official: 'Official', playtest: 'Playtest', homebrew: 'Homebrew' };

/**
 * A random id. Not `crypto.randomUUID()`: that only exists in a secure context,
 * and a phone opening the dev server by its network address is not one.
 */
export function newId(): string {
	return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function createWarband(game: string, faction: Faction, name: string): Warband {
	return {
		id: newId(),
		game,
		factionId: faction.id,
		name,
		picks: Object.fromEntries(faction.choices.map((c) => [c.id, []])),
		fighters: []
	};
}

/** Whether two warbands hold the same, leaving out when each was last changed. */
export function sameWarband(a: Warband, b: Warband): boolean {
	const { updatedAt: _a, ...left } = a;
	const { updatedAt: _b, ...right } = b;
	return equal(left, right);
}

function equal(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	/* A key holding `undefined` is a key the JSON on disk does not have. */
	const keys = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined);
	const ka = keys(a);
	if (ka.length !== keys(b).length) return false;
	return ka.every((k) => equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export function createFighter(fighterId: string): FighterInstance {
	return { instanceId: newId(), fighterId, name: '', wargear: [], picks: [] };
}

/** Every option the fighter's own choices offer, choice after choice. */
export function offeredOptions(fighter: Fighter): FighterChoiceOption[] {
	return (fighter.choices ?? []).flatMap((c) => c.options);
}

/** The options the fighter has under its own choices, picked or given, in the order the choices offer them. */
export function chosenOptions(instance: FighterInstance, fighter: Fighter): FighterChoiceOption[] {
	const picks = instance.picks ?? [];
	return (fighter.choices ?? []).flatMap((c) => c.options.filter((o) => picks.includes(o.id) || c.given?.includes(o.id)));
}

/**
 * How many the choice takes for this fighter: its `pick` and what the options
 * the fighter has raise it by, such as Studious' one more spell.
 */
export function pickOf(choice: FighterChoice, instance: FighterInstance, fighter: Fighter): number {
	if (!choice.id) return choice.pick;
	return chosenOptions(instance, fighter).reduce((n, { raises }) => n + (raises && raises.choice === choice.id ? raises.by : 0), choice.pick);
}

/**
 * What the fighters' picks add to the purse, such as Necropolis' Miserly: while
 * the warband has not fought, so a pick taken back takes it back too. With its
 * first battle it is part of its `gold`.
 */
export function pickedPurse(warband: Warband, faction: Faction): number {
	if (warband.history?.length) return 0;
	const fighters = new Map(faction.fighters.map((f) => [f.id, f]));
	return warband.fighters.reduce((sum, instance) => {
		const fighter = fighters.get(instance.fighterId);
		return fighter ? chosenOptions(instance, fighter).reduce((n, o) => n + (o.purse ?? 0), sum) : sum;
	}, 0);
}

/** The whole purse the warband's cost is held against: its `gold`, else the game's budget, and what its picks add. */
export function purse(warband: Warband, game: GameSystem, faction: Faction): number {
	return (warband.gold ?? game.budget) + pickedPurse(warband, faction);
}

/** How many fighters the warband counts as, for its faction's size: one each, or what the fighter's `counts` says. */
export function warbandSize(warband: Warband, faction: Faction): number {
	const counts = new Map(faction.fighters.map((f) => [f.id, f.counts ?? 1]));
	return warband.fighters.reduce((sum, f) => sum + (counts.get(f.fighterId) ?? 1), 0);
}

/**
 * The wargear the warband's stronghold upgrades let this fighter carry beyond
 * its own lists, such as the Armourer's Full-plate for a henchman, with how
 * many fighters may carry it so.
 */
export function openedTo(warband: Pick<Warband, 'upgrades'>, game: GameSystem, faction: Faction, fighter: Fighter) {
	const held = new Set(warband.upgrades ?? []);
	return (game.holdings?.upgrades(faction) ?? [])
		.filter((u) => held.has(u.id))
		.flatMap((u) => (u.opens ?? []).map((o) => ({ ...o, source: u.name })))
		.filter((o) => fighter.keywords.includes(o.keyword) && !fighter.wargear.includes(o.wargear));
}

/** The fighter type with what the stronghold opens to it among its wargear, as the builder offers it and `validate` allows it. */
export function withOpened(warband: Pick<Warband, 'upgrades'>, game: GameSystem, faction: Faction, fighter: Fighter): Fighter {
	const opened = openedTo(warband, game, faction, fighter).map((o) => o.wargear);
	return opened.length ? { ...fighter, wargear: [...fighter.wargear, ...opened.filter((id, i) => opened.indexOf(id) === i)] } : fighter;
}

/**
 * Characteristics set to figures the rules print, as level-0 advances named
 * after `source`: each the difference to the fighter's profile with its picks,
 * none where a figure is already there. An encounter's recruit and a promoted
 * Skeleton Guard are written so.
 */
export function advancesSetting(instance: FighterInstance, fighter: Fighter, effects: ActiveEffect[], set: Record<string, number>, source: string): Advance[] {
	const profile = profileOf(instance, fighter, effects);
	return Object.entries(set).flatMap(([key, value]) => {
		const start = profile[key];
		return typeof start === 'number' && value !== start ? [{ level: 0, stat: key, bonus: value - start, source }] : [];
	});
}

/** The warband with its whole purse at `total`, its `gold` written without what its picks add while they count. */
export function withPurse(warband: Warband, faction: Faction, total: number): Warband {
	return { ...warband, gold: total - pickedPurse(warband, faction) };
}

/**
 * The fighter's profile with what its own picks add, such as Fight +1 from
 * Martial Discipline, and what the warband's add, such as Huntsmen's Shoot +1.
 */
export function profileOf(instance: FighterInstance, fighter: Fighter, effects: ActiveEffect[]): Fighter['profile'] {
	const profile = { ...fighter.profile };
	const raise = (key: string, bonus: number) => {
		const value = profile[key];
		if (typeof value === 'number') profile[key] = value + bonus;
	};
	for (const option of chosenOptions(instance, fighter)) {
		for (const [key, bonus] of Object.entries(option.bonus ?? {})) raise(key, bonus);
	}
	for (const { stat, bonus } of pickedStats(fighter, effects)) raise(stat, bonus);
	return profile;
}

/** A fighter's type as the faction names it, else its id. */
export function fighterType(instance: FighterInstance, faction: Faction): string {
	return faction.fighters.find((f) => f.id === instance.fighterId)?.name ?? instance.fighterId;
}

/** A fighter's own name, else `Unnamed` and its type, so a name left to give shows as such. */
export function fighterName(instance: FighterInstance, faction: Faction): string {
	return instance.name.trim() || `Unnamed ${fighterType(instance, faction)}`;
}

/** What one fighter costs with everything it carries and what its own pick costs, the warband's picks counted into its own price. */
export function fighterCost(instance: FighterInstance, faction: Faction, effects: ActiveEffect[]): number {
	const fighter = faction.fighters.find((f) => f.id === instance.fighterId);
	const base = fighter ? recruitCost(fighter, effects) + chosenOptions(instance, fighter).reduce((sum, o) => sum + (o.cost ?? 0), 0) : 0;
	return instance.wargear.reduce((sum, id) => sum + (faction.wargear.find((w) => w.id === id)?.cost ?? 0), base);
}

/** A fighter's role keyword, the first of the game's roles it carries, else the game's default: `leader`. */
export function roleKeyOf(fighter: Fighter, game: GameSystem): string | null {
	return game.roles.find((r) => fighter.keywords.includes(r)) ?? game.defaultRole ?? null;
}

/** A fighter's role as the game names it, capitalised: `Leader`, `Brute`. Null where it has none. */
export function roleOf(fighter: Fighter, game: GameSystem): string | null {
	const role = roleKeyOf(fighter, game);
	return role ? role[0].toUpperCase() + role.slice(1) : null;
}

/** A limit as a heading or a column prints it: `1`, `0–3`, `5+`, `any`. */
export function formatSpan(limit: Span): string {
	if (limit.max === null) return limit.min ? `${limit.min}+` : 'any';
	if (limit.min === limit.max) return `${limit.min}`;
	return `${limit.min}–${limit.max}`;
}

/** A run of a faction's fighters under one heading, for the faction's preview and the recruit list. */
export interface FighterSection {
	/** `Leaders (1)`, `Heroes`; null where the game lists its fighters as one. */
	label: string | null;
	/** The heading without its limit: `Leaders`. */
	title: string | null;
	/** Whether the heading names the limit, so a fighter's own only matters where it is tighter. */
	limited: boolean;
	fighters: Fighter[];
}

/**
 * Where the game counts fighters in groups, as Black Death City does, the
 * fighters follow them like the rulebook's Fighters List: "Leaders (1)" and so
 * on. A game without groups but with role headings, as Wyrdcry, puts each
 * fighter under its role as roleKeyOf finds it; those headings set no limit.
 * Fighters no heading takes come last, under Other. Without either it is one list.
 */
export function fighterSections(faction: Faction, game: GameSystem): FighterSection[] {
	const labels = game.roleLabels;
	if (!game.groups.length && !labels) return [{ label: null, title: null, limited: false, fighters: faction.fighters }];
	const grouped: FighterSection[] = game.groups.length
		? game.groups.map((g) => ({
				label: `${g.label} (${formatSpan(g.limit)})`,
				title: g.label,
				limited: true,
				fighters: faction.fighters.filter((f) => f.keywords.includes(g.keyword))
			}))
		: game.roles
				.filter((r) => labels?.[r])
				.map((r) => ({
					label: labels![r],
					title: labels![r],
					limited: false,
					fighters: faction.fighters.filter((f) => roleKeyOf(f, game) === r)
				}));
	const placed = new Set(grouped.flatMap((s) => s.fighters));
	const rest = faction.fighters.filter((f) => !placed.has(f));
	return [...grouped, ...(rest.length ? [{ label: 'Other', title: 'Other', limited: false, fighters: rest }] : [])].filter(
		(s) => s.fighters.length
	);
}

/** A characteristic as the profile prints it: `5"`, `3+`, `4`, a dash where there is none, or a roll as printed. */
export function formatStat(def: StatDef, value: number | string | null | undefined): string {
	if (value === null || value === undefined) return '–';
	if (typeof value === 'string') return value;
	if (def.format === 'inches') return `${value}"`;
	if (def.format === 'target') return `${value}+`;
	return String(value);
}

/*
 * The warband as it would be after a change, built beside it rather than into
 * it, so the change can be checked before it is offered. Shallow: only what the
 * change touches is copied.
 */

/**
 * The wargear on offer that this fighter could never take, whatever else it
 * carries – a HEROes' weapon for a henchman, armour for a WIZARD – by id, with
 * the game's short reason. The game's carrying rules refuse it on its own.
 */
export function neverCarried(fighter: Fighter, faction: Faction, game: GameSystem): Map<string, string> {
	const never = new Map<string, string>();
	/* What the Covenant or the game gives it, such as a keyword, counts as carried. */
	const given = (fighter.choices ?? []).flatMap((c) => (c.given ?? []).flatMap((id) => c.options.find((o) => o.id === id)?.keywords ?? []));
	const holding = given.length ? { ...fighter, keywords: [...fighter.keywords, ...given] } : fighter;
	for (const id of fighter.wargear) {
		const refused = game.carry?.(holding, faction, [id])[0];
		if (refused) never.set(id, refused.short);
	}
	return never;
}

/**
 * The fighters in the order of the game's roles – for Wyrdcry the leader, the
 * heroes, the henchmen – and whoever carries none of them last, as a BEAST or a
 * THRALL; not by the default role, which would put them among the henchmen.
 * Stable, so within a role they stay in the order they were recruited. As the
 * Warband Deck orders its roster.
 */
export function inRankOrder(fighters: FighterInstance[], faction: Faction, game: GameSystem): FighterInstance[] {
	const rankOf = (instance: FighterInstance) => {
		const fighter = faction.fighters.find((f) => f.id === instance.fighterId);
		const at = fighter ? game.roles.findIndex((r) => fighter.keywords.includes(r)) : -1;
		return at < 0 ? game.roles.length : at;
	};
	return [...fighters].sort((a, b) => rankOf(a) - rankOf(b));
}

/**
 * The recruit takes its place by role, and the warband falls into that order
 * with it. It starts with the counters the game gives a fighter of its kind.
 */
export function withFighter(warband: Warband, fighterId: string, faction: Faction, game: GameSystem): Warband {
	const type = faction.fighters.find((f) => f.id === fighterId);
	const tally = type ? game.campaign?.recruited?.(type) : undefined;
	const recruit = { ...createFighter(fighterId), ...(tally && Object.keys(tally).length ? { tally } : {}) };
	/* A leader recruited where a fighter took the lead in its place, as Black Death City's Champion assuming command, ends that. */
	const ends = !!game.succession?.replaces && !!type?.keywords.includes(LEADER);
	const fighters = ends ? warband.fighters.map(({ leader: _leader, ...f }) => f) : warband.fighters;
	return { ...warband, fighters: inRankOrder([...fighters, recruit], faction, game) };
}

/**
 * Another recruit of the fighter's type, picking and carrying what it does –
 * except a pick only one fighter may have, such as a skill, or one the whole
 * warband holds a few of, such as a Covenant's trait, which stays open.
 * Nothing it gained or lost in a campaign comes along, nor its name or texts.
 */
export function withCopy(warband: Warband, instanceId: string, faction: Faction, game: GameSystem): Warband {
	const model = warband.fighters.find((f) => f.instanceId === instanceId);
	if (!model) return warband;
	const added = withFighter(warband, model.fighterId, faction, game);
	const recruit = added.fighters.find((f) => !warband.fighters.some((g) => g.instanceId === f.instanceId))!;
	const fighter = faction.fighters.find((f) => f.id === model.fighterId);
	const theirs = new Set((fighter?.choices ?? []).filter((c) => c.unique || c.across !== undefined).flatMap((c) => c.options.map((o) => o.id)));
	const copy = { ...recruit, wargear: [...model.wargear], picks: (model.picks ?? []).filter((id) => !theirs.has(id)) };
	return { ...added, fighters: added.fighters.map((f) => (f.instanceId === recruit.instanceId ? copy : f)) };
}

export function withInstance(warband: Warband, instance: FighterInstance, index: number): Warband {
	const fighters = [...warband.fighters];
	fighters.splice(Math.min(index, fighters.length), 0, instance);
	return { ...warband, fighters };
}

export function withWargear(warband: Warband, instanceId: string, wargearId: string): Warband {
	return {
		...warband,
		fighters: warband.fighters.map((f) =>
			f.instanceId === instanceId ? { ...f, wargear: [...f.wargear, wargearId] } : f
		)
	};
}

/**
 * The piece that replaces an id the faction no longer knows, by its
 * `Wargear.replaces`: the first offered to the fighter, else the first in the
 * faction's data. Null for a known id and for one nothing replaces.
 */
function replacementOf(id: string, faction: Faction, fighter?: Fighter): string | null {
	if (faction.wargear.some((w) => w.id === id)) return null;
	const candidates = faction.wargear.filter((w) => w.replaces?.includes(id));
	return (candidates.find((w) => fighter?.wargear.includes(w.id)) ?? candidates[0])?.id ?? null;
}

/**
 * The warband with every replaced id its fighters carry or its stash holds
 * swapped for the piece that replaces it, for a warband stored or imported
 * under an older edition of the rules. The same warband where nothing changes.
 */
export function upgrade(warband: Warband, faction: Faction): Warband {
	const swap = (ids: string[], fighter?: Fighter) => {
		const swapped = ids.map((id) => replacementOf(id, faction, fighter) ?? id);
		return swapped.some((id, i) => id !== ids[i]) ? swapped : ids;
	};
	const fighters = warband.fighters.map((instance) => {
		const wargear = swap(instance.wargear, faction.fighters.find((f) => f.id === instance.fighterId));
		return wargear === instance.wargear ? instance : { ...instance, wargear };
	});
	const stash = warband.stash && swap(warband.stash);
	if (fighters.every((f, i) => f === warband.fighters[i]) && stash === warband.stash) return warband;
	return { ...warband, fighters, ...(stash ? { stash } : {}) };
}

export function withFighterPicks(warband: Warband, instanceId: string, picks: string[]): Warband {
	return { ...warband, fighters: warband.fighters.map((f) => (f.instanceId === instanceId ? { ...f, picks } : f)) };
}

export function withPicks(warband: Warband, choiceId: string, picked: string[]): Warband {
	return { ...warband, picks: { ...warband.picks, [choiceId]: picked } };
}
