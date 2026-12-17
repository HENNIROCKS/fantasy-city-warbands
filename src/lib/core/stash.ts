/**
 * What the back of the warband card writes: gold added, pieces of the stash
 * sold or thrown away, battles added or struck and the colour, as the Wyrdcry
 * Warband Deck keeps them there, a unique piece taken from the opponent, as a
 * magic item stolen in battle, and the name, fluff, notes and campaign
 * counters, as the back of a fighter's card has them, and – to take back a
 * tap made by mistake – the searches since the battle and a warband marked
 * disbanded. The draft is held apart
 * from the warband until Done writes it in one go; Cancel lets it fall.
 *
 * `gold` is the whole purse – what the warband is worth together with what it
 * has left – so a piece leaving the stash takes its price out of the purse
 * along with the value, and the gold left stays where it was; a sale then adds
 * what the piece brings.
 */

import { findsOf } from './finds';
import type { BattleRecord, Faction, GameSystem, Warband } from './types';
import { newId, pickedPurse, purse } from './warband';

export interface StashOut {
	/** The piece's place in the stash as stored, which nothing moves until Done. */
	index: number;
	/** Sold for `saleOf()`; otherwise thrown away for nothing. */
	sold: boolean;
	/** What a piece sold at a rolled price brought, as tapped in, null until it is; missing for one sold at its price. */
	silver?: number | null;
}

/** The figures a roll such as `2d6x5` can come to: the lowest, the highest, and the step between them. */
export function rollRange(roll: string): { min: number; max: number; step: number } | null {
	const match = /^(\d*)d(\d+)(?:x(\d+))?$/.exec(roll);
	if (!match) return null;
	const dice = Number(match[1] || 1);
	const times = Number(match[3] || 1);
	return { min: dice * times, max: dice * Number(match[2]) * times, step: times };
}

/** Every figure a roll such as `2d6x5` can come to, the lowest first. */
export function rollValues(roll: string): number[] {
	const range = rollRange(roll);
	if (!range) return [];
	return Array.from({ length: (range.max - range.min) / range.step + 1 }, (_, i) => range.min + i * range.step);
}

/** The battle being entered and not yet added. */
export interface PendingBattle {
	date: string;
	result: BattleRecord['result'] | null;
	opponentWarband: string;
	opponentPlayer: string;
}

export interface WarbandBackDraft {
	/** Blank, or the faction's own name, for a warband not yet named. */
	name: string;
	fluff: string;
	notes: string;
	/** The deck's colour, null for the card green. */
	colour: string | null;
	/** The game's campaign counters for the warband, such as favour, by key. */
	tally: Record<string, number>;
	/** Sums of gold added, in order; Done writes their total. */
	goldAdded: number[];
	stashOut: StashOut[];
	/** Unique pieces taken from the opponent, such as a magic item, put in the stash on Done. */
	stashIn: string[];
	/** The battles as the back shows them, those added on it included. */
	history: BattleRecord[];
	/** Battles struck, dropped on Done and brought back until then. */
	removed: string[];
	pending: PendingBattle;
	/** Whether the searches since the battle are cleared: every searcher free again, what was found and not bought gone. */
	clearSearches: boolean;
	/** Whether the attempts at an upgrade since the battle are cleared: every fighter free for another. What they cost and brought stays. */
	clearAttempts: boolean;
	/** Whether a warband marked disbanded is taken back to building. */
	undisband: boolean;
}

export function emptyPending(date: string): PendingBattle {
	return { date, result: null, opponentWarband: '', opponentPlayer: '' };
}

/** A piece's price as the warband's value counts it. */
export function priceOf(id: string, faction: Faction): number {
	return faction.wargear.find((w) => w.id === id)?.cost ?? 0;
}

/**
 * What a piece would sell for: its own `sale`, else the game's price for it –
 * 0 where the game sells nothing back, the piece has no price or is unique.
 */
export function saleOf(id: string, faction: Faction, game: GameSystem): number {
	const piece = faction.wargear.find((w) => w.id === id);
	if (!piece || piece.unique) return 0;
	if (piece.sale) return piece.sale;
	return piece.cost > 0 && game.salePrice ? game.salePrice(piece.cost) : 0;
}

/** The roll a piece's price is made by when sold, such as `d6x5`; null where it sells at a price or not at all. */
export function saleRollOf(id: string, faction: Faction): string | null {
	const piece = faction.wargear.find((w) => w.id === id);
	return piece && !piece.unique && piece.saleRoll && rollRange(piece.saleRoll) ? piece.saleRoll : null;
}

/** What the draft brings into the gold left: what is added, and what is sold – a roll not yet tapped in brings nothing. */
export function goldIn(stash: string[], draft: WarbandBackDraft, faction: Faction, game: GameSystem): number {
	const added = draft.goldAdded.reduce((sum, amount) => sum + amount, 0);
	const sold = draft.stashOut.reduce(
		(sum, { index, sold, silver }) => sum + (sold ? (silver === null ? 0 : (silver ?? saleOf(stash[index] ?? '', faction, game))) : 0),
		0
	);
	return added + sold;
}

/** How many pieces are sold at a roll that has not been tapped in: Done waits for them. */
export function openSales(draft: WarbandBackDraft): number {
	return draft.stashOut.filter((out) => out.sold && out.silver === null).length;
}

export function toRecord(pending: PendingBattle): BattleRecord | null {
	if (!pending.result || !pending.date) return null;
	return {
		id: newId(),
		date: pending.date,
		result: pending.result,
		opponentWarband: pending.opponentWarband.trim(),
		opponentPlayer: pending.opponentPlayer.trim()
	};
}

/**
 * The warband as Done writes it. A battle left filled in but not added is
 * taken in as well – its result is picked, so it was meant, and Done is not
 * the place to lose it.
 */
export function applyBack(warband: Warband, game: GameSystem, faction: Faction, draft: WarbandBackDraft): Warband {
	const stash = warband.stash ?? [];
	const gone = new Set(draft.stashOut.map((out) => out.index));
	const removed = draft.stashOut.reduce((sum, { index }) => sum + priceOf(stash[index] ?? '', faction), 0);
	const taken = draft.stashIn.reduce((sum, id) => sum + priceOf(id, faction), 0);
	const pending = toRecord(draft.pending);
	const history = [...draft.history.filter((r) => !draft.removed.includes(r.id)), ...(pending ? [pending] : [])];
	/* What the picks add stays out of the gold until a battle is added, and leaves it again with the battle struck. */
	const picked = pickedPurse({ ...warband, history }, faction);
	const changed = draft.goldAdded.length > 0 || gone.size > 0 || draft.stashIn.length > 0 || picked !== pickedPurse(warband, faction);
	const { fluff: _fluff, notes: _notes, disbanded, ...rest } = warband;
	const since = draft.clearSearches || draft.clearAttempts ? findsOf(warband) : null;
	const { upgraded, ...searches } = since ?? { after: '', searched: [], found: [] };
	const finds = since && {
		...searches,
		...(draft.clearSearches ? { searched: [], found: searches.found.filter((f) => f.bought).map((f) => ({ ...f, copies: f.bought! })) } : {}),
		...(upgraded && !draft.clearAttempts ? { upgraded } : {})
	};
	const fluff = draft.fluff.trim();
	const notes = draft.notes.trim();
	const counted = Object.fromEntries(Object.entries(draft.tally).filter(([key, value]) => value !== 0 || warband.tally?.[key] !== undefined));
	return {
		...rest,
		name: draft.name.trim(),
		...(fluff ? { fluff } : {}),
		...(notes ? { notes } : {}),
		...(draft.colour || warband.colour !== undefined ? { colour: draft.colour } : {}),
		...(Object.keys(counted).length || warband.tally ? { tally: counted } : {}),
		...(changed ? { gold: purse(warband, game, faction) + goldIn(stash, draft, faction, game) - removed + taken - picked } : {}),
		...(gone.size || draft.stashIn.length ? { stash: [...stash.filter((_, i) => !gone.has(i)), ...draft.stashIn] } : {}),
		...(history.length || warband.history ? { history } : {}),
		...(finds ? { finds } : {}),
		...(disbanded && !draft.undisband ? { disbanded } : {})
	};
}
