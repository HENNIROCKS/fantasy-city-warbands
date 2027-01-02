/**
 * Ending a battle as the Wyrdcry Warband Deck does: the result and the shards,
 * then the injuries of who was taken out of action, then the roll each fighter
 * makes for a level – or, as in Black Death City, the experience it earns –,
 * the temporary injuries that heal, then what a search party finds
 * (`explore.ts`) and the income, then the line in the battle history
 * (`history.ts`) – answered in the aftermath's sheet and written into the
 * warband in one go. What each answer is worth is
 * the game's (`GameSystem.aftermath`, `GameSystem.injuries`); what an injury
 * does once – a death, a surgeon, a missed battle, a robbery, a capture – is
 * the same in every game and carried out here.
 */

import { stateOf, type BattleState, type FighterBattleState } from './battle';
import { carriedIds, heldUses } from './card';
import { LEADER, activeEffects, recruitCost } from './effects';
import { encountersOf, findsOf, hasEffect, noExploration, partyOf, tableOf, type EncounterAnswer, type ExploreAnswer, type FighterFind, type Finds } from './explore';
import { applyHoldings, noCollecting, noSeizing, tallyRecruits, tallySteps, type CollectAnswer, type SeizeAnswer } from './holdings';
import { battleRecord, startBattleEnd, type BattleEnd } from './history';
import { neverEarns, ruleIdsOf } from './earns';
import { canLead, disbandedAfter, keywordsOf, leaderOf } from './leader';
import { priceOf } from './stash';
import { warbandCost } from './validate';
import { standingRaised, type UnderdogState } from './underdog';
import { advancesSetting, purse, withFighter, withPurse } from './warband';
import type { Aftermath, BattleRecord, Faction, Fighter, FighterInstance, GameSystem, InjuryResolution, Scenario, ScenarioSpoils, Warband, Wargear } from './types';

/** Whether a surgeon was paid and what the roll said, for a result that needs one: none, and the fighter dies; else the roll. */
export type SurgeonAnswer = 'none' | 'died' | 'survived';

/** A fighter asked for its roll, with its answers as the battle left them. */
export interface AftermathRow {
	instanceId: string;
	name: string;
	/** Whether it took part in the battle; one that did not rolls nothing. */
	tookPart: boolean;
	/** The keywords its fighter carries, for a mark only some may take. */
	keywordIds: string[];
	/** By the key of each of the game's modifiers. */
	answers: Record<string, boolean>;
	/** The levels its roll – both rolls, when it is marked – came to, as tapped. */
	levels: number;
	/** What it earns into the game's `experience` counter, as tapped. */
	earned: number;
}

export interface AftermathDraft extends BattleEnd {
	rows: AftermathRow[];
	/**
	 * Who the battle left out of action, by instance id. The injury rolls and
	 * the modifier that asks after it both read this one list.
	 */
	out: string[];
	/** The result each of them rolled, by instance id: an id on the game's injury table. */
	injuries: Record<string, string>;
	/** For a fighter that dies, whether the roll for its equipment recovered it, by instance id. Missing reads as lost. */
	recovered: Record<string, boolean>;
	/** For a fighter whose result needs a surgeon, what came of it, by instance id. Missing changes nothing. */
	surgeon: Record<string, SurgeonAnswer>;
	/** For a fighter that keeps an [Injury], whether it is temporary, where the game's `duration` asks; missing reads as permanent. */
	temporary: Record<string, boolean>;
	/** The temporary injuries taken before this aftermath that heal in it, by `healKey`. */
	healed: string[];
	/** The single-use pieces used up in the battle, by instance id: the place of each in the fighter's wargear. */
	used: Record<string, number[]>;
	/** What the roll a used piece asks for came to, by `usedKey`: true for the result that brings the injury. Missing is not yet rolled and changes nothing. */
	afterUse: Record<string, boolean>;
	/** For a fighter taken out of action that bears a unique piece, whether the opponent's roll stole it, by instance id. Missing reads as kept. */
	stolen: Record<string, boolean>;
	/** How many enemies each fighter took out, as the battle counted them, by instance id; missing is none. */
	enemiesOut: Record<string, number>;
	/** Who never rolls, named under the rows. */
	excluded: string[];
	/** Who was hired for the battle and leaves with it, and the fee that comes off the gold left. */
	hired: { name: string; fee: number }[];
	/** The warband as the underdog of the battle: what it adds to each roll and the bonuses it picked. Null where it was not one. */
	underdog: UnderdogState | null;
	/** The fighters marked to roll twice, in the order they were marked. */
	marked: string[];
	/** Who takes the lead where the leader dies, by instance id; null while none is picked. */
	successor: string | null;
	/** Wyrdstone shards delivered. */
	shards: number;
	/** Who went to explore, the encounters they ran into and what they found, where the game sends a search party out. */
	explore: ExploreAnswer;
	/** Who took which holding, and the stronghold's upgrade, where the game has holdings. */
	seize: SeizeAnswer;
	/** The income, what the holdings turn into, and the downtime's leeching, where the game has holdings. */
	collect: CollectAnswer;
	/** What the scenario leaves the warband, named after it, with the rows picked by their roll; null where it leaves nothing. */
	spoils: { source: string; rule: ScenarioSpoils; picked: string[] } | null;
}

/** A fighter as the aftermath needs it: its name, and the keywords it carries and the ids of the rules it has, as the rules write them. */
export interface AftermathFighter {
	instanceId: string;
	name: string;
	keywordIds: string[];
	ruleIds: string[];
	/** Whether an injury keeps it out of the battle, such as a capture: it is asked nothing and starts as not taking part. */
	away?: boolean;
}

/**
 * Who is asked, read once when the battle starts ending, each answer as the
 * game starts it. Whether a fighter fought at all is not something a battle's
 * state can prove, so a game starts that one as yes and the player takes out
 * who sat this one out.
 */
export function startAftermath(
	rules: Aftermath,
	fighters: AftermathFighter[],
	battle: BattleState | null,
	history: BattleRecord[] = [],
	hired: AftermathDraft['hired'] = [],
	underdog: UnderdogState | null = null,
	scenario: Pick<Scenario, 'name' | 'spoils'> | null = null
): AftermathDraft {
	const earns = (f: AftermathFighter) => !neverEarns(rules, f.keywordIds, f.ruleIds);
	return {
		...startBattleEnd(battle, history),
		rows: fighters
			.filter((f) => earns(f) && !f.away)
			.map((f) => ({
				instanceId: f.instanceId,
				name: f.name,
				tookPart: true,
				keywordIds: f.keywordIds,
				answers: Object.fromEntries(
					rules.modifiers.map((q) => [q.key, startAnswer(q.start, stateOf(battle, f.instanceId))])
				),
				levels: 0,
				earned: 0
			})),
		excluded: fighters.filter((f) => !earns(f) && !f.away).map((f) => f.name),
		hired,
		underdog,
		out: fighters.filter((f) => !f.away && stateOf(battle, f.instanceId).out).map((f) => f.instanceId),
		injuries: {},
		recovered: {},
		surgeon: {},
		temporary: {},
		healed: [],
		used: {},
		afterUse: {},
		stolen: {},
		enemiesOut: Object.fromEntries(
			fighters.map((f) => [f.instanceId, stateOf(battle, f.instanceId).enemiesOut] as const).filter(([, count]) => count > 0)
		),
		marked: [],
		successor: null,
		shards: 0,
		explore: noExploration(),
		seize: noSeizing(),
		collect: noCollecting(),
		spoils: scenario?.spoils ? { source: scenario.name, rule: scenario.spoils, picked: [] } : null
	};
}

/** The rows of its find table that the scenario's spoils can be picked from; none where it leaves nothing. */
export function spoilRows(game: GameSystem, draft: AftermathDraft) {
	const table = draft.spoils && game.aftermath?.explore ? tableOf(game.aftermath.explore, draft.spoils.rule.table) : undefined;
	return table ? { table, rows: table.rows } : null;
}

/** The wargear ids the rows picked bring into the stash, a copy each; a row that brings none, as a Legendary Blade, adds nothing. */
export function spoilsOf(game: GameSystem, draft: AftermathDraft): string[] {
	const found = spoilRows(game, draft);
	if (!found || !draft.spoils) return [];
	return found.rows
		.filter((r) => draft.spoils!.picked.includes(r.roll))
		.flatMap((r) => r.gains.flatMap((g) => ('wargear' in g ? Array.from({ length: typeof g.copies === 'number' ? g.copies : 1 }, () => g.wargear) : [])));
}

/** Taps a row of the spoils in or out; none beyond the most the scenario allows. */
export function toggleSpoil(draft: AftermathDraft, roll: string) {
	const spoils = draft.spoils;
	if (!spoils) return;
	if (spoils.picked.includes(roll)) spoils.picked = spoils.picked.filter((r) => r !== roll);
	else if (spoils.picked.length < spoils.rule.most) spoils.picked = [...spoils.picked, roll];
}

/** The answer a modifier starts with, from what the battle left the fighter with. */
function startAnswer(start: Aftermath['modifiers'][number]['start'], state: FighterBattleState): boolean {
	if (start === 'not-out') return !state.out;
	if (start === 'enemy-out') return state.enemiesOut > 0;
	return start === 'yes';
}

/**
 * Takes a fighter out of action or back, for the injuries and the roll alike:
 * the modifier that starts from the battle's state follows, and a fighter
 * brought back drops the result it was given.
 */
export function toggleOut(draft: AftermathDraft, rules: Aftermath, instanceId: string) {
	const out = !draft.out.includes(instanceId);
	draft.out = out ? [...draft.out, instanceId] : draft.out.filter((id) => id !== instanceId);
	if (!out) {
		delete draft.injuries[instanceId];
		delete draft.recovered[instanceId];
		delete draft.surgeon[instanceId];
		delete draft.temporary[instanceId];
		delete draft.stolen[instanceId];
	}
	const row = draft.rows.find((r) => r.instanceId === instanceId);
	for (const modifier of rules.modifiers) if (row && modifier.start === 'not-out') row.answers[modifier.key] = !out;
}

/**
 * Which roll on the injury table is meant: the battle's, answered under the
 * fighter's instance id for one taken out of action, or one an encounter of
 * the search party asks, answered under `exploreKey`, with the results the
 * encounter reads as others – Captured as Dead – in `treat`.
 */
export interface InjuryAt {
	key: string;
	treat: Record<string, string>;
	battle: boolean;
}

export const battleAt = (instance: FighterInstance): InjuryAt => ({ key: instance.instanceId, treat: {}, battle: true });
export const exploreKey = (instanceId: string) => `explore:${instanceId}`;

/** The result tapped at a roll, as the encounter reads it; undefined where none is, or the battle's roll is not the fighter's. */
export function rolledAt(draft: AftermathDraft, instance: FighterInstance, at: InjuryAt): string | undefined {
	const tapped = at.battle && !draft.out.includes(instance.instanceId) ? undefined : draft.injuries[at.key];
	return tapped === undefined ? undefined : (at.treat[tapped] ?? tapped);
}

/** What the result a fighter was given comes to, as the game resolves it; null where it was given none or rolls none. */
export function injuryOf(draft: AftermathDraft, game: GameSystem, faction: Faction, instance: FighterInstance, at = battleAt(instance)): InjuryResolution | null {
	const rolled = rolledAt(draft, instance, at);
	const type = faction.fighters.find((f) => f.id === instance.fighterId);
	if (!rolled || !type || !game.injuries?.table(instance, type, faction)) return null;
	return game.injuries.resolve(instance, type, faction, rolled);
}

/** Whether the result a fighter was given, as answered, kills it: dead on the table, or no surgeon, or a surgeon who failed. */
export function diesOf(draft: AftermathDraft, game: GameSystem, faction: Faction, instance: FighterInstance, at = battleAt(instance)): boolean {
	const outcome = injuryOf(draft, game, faction, instance, at)?.result.outcome;
	const surgeon = outcome === 'surgeon' ? draft.surgeon[at.key] : undefined;
	return outcome === 'dead' || surgeon === 'none' || surgeon === 'died';
}

/** The rolls on the injury table the search party's encounters ask, by the fighter's instance id. */
export function exploreRolls(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft): Map<string, InjuryAt> {
	const found = foundOf(warband, game, faction, draft);
	return new Map(
		(found?.fighters ?? []).flatMap((f) => (f.roll ? [[f.instanceId, { key: exploreKey(f.instanceId), treat: f.roll.treat, battle: false }] as const] : []))
	);
}

/** Whether the fighter leaves the warband with the aftermath: dead after the battle or after an encounter, or taken by one. */
export function lostOf(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft, instance: FighterInstance): boolean {
	if (diesOf(draft, game, faction, instance)) return true;
	const at = exploreRolls(warband, game, faction, draft).get(instance.instanceId);
	if (at && diesOf(draft, game, faction, instance, at)) return true;
	return !!foundOf(warband, game, faction, draft)?.fighters.some((f) => f.instanceId === instance.instanceId && f.remove);
}

/** The key of one piece of a fighter's wargear, for the roll it asks for once used. */
export const usedKey = (instanceId: string, index: number) => `${instanceId}:${index}`;

/** The single-use pieces each fighter at the battle carries, with their place in its wargear; fighters without any are left out. */
export function singleUseOf(warband: Warband, faction: Faction): { instance: FighterInstance; pieces: { index: number; wargear: Wargear }[] }[] {
	return warband.fighters.flatMap((instance) => {
		if (instance.away) return [];
		const pieces = instance.wargear.flatMap((id, index) => {
			const wargear = faction.wargear.find((w) => w.id === id);
			return wargear?.singleUse ? [{ index, wargear }] : [];
		});
		return pieces.length ? [{ instance, pieces }] : [];
	});
}

/**
 * The single-use pieces ticked off on the cards in the battle, as the
 * aftermath's `used` starts them: by fighter, the place of each in its wargear.
 * A piece its profile carries is not bought, and is not struck.
 */
export function usedInBattle(warband: Warband, faction: Faction, battle: BattleState | null): AftermathDraft['used'] {
	return Object.fromEntries(
		warband.fighters.flatMap((instance) => {
			if (instance.away) return [];
			const places: number[] = [];
			for (const use of heldUses(stateOf(battle, instance.instanceId).used, carriedIds(instance, faction), faction)) {
				const index = instance.wargear.findIndex((id, i) => id === use.wargear && !places.includes(i));
				if (index >= 0) places.push(index);
			}
			return places.length ? [[instance.instanceId, places]] : [];
		})
	);
}

/** The unique pieces a fighter bears, such as a magic item, where the game has them stolen from a fighter taken out of action. */
export function stealable(instance: FighterInstance, faction: Faction, rules: Aftermath): Wargear[] {
	if (!rules.theft) return [];
	return instance.wargear.flatMap((id) => faction.wargear.find((w) => w.id === id && w.unique) ?? []);
}

/** Marks a piece as used up or takes it back, and with it what its roll came to. */
export function toggleUsed(draft: AftermathDraft, instanceId: string, index: number) {
	const used = draft.used[instanceId] ?? [];
	if (used.includes(index)) {
		draft.used[instanceId] = used.filter((i) => i !== index);
		delete draft.afterUse[usedKey(instanceId, index)];
	} else draft.used[instanceId] = [...used, index];
}

/** Whether a fighter that dies stays on the roster, marked dead: a leader, where the game has no one take its place. */
export const staysDead = (game: GameSystem, type: Fighter) => !game.succession && type.keywords.includes(LEADER);

/** The fighter leading the warband, where the answers have it leave – after the battle or exploring; null where it stays, or the game has no one take its place. */
export function fallenLeader(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft): FighterInstance | null {
	const leader = game.succession ? leaderOf(warband, faction) : null;
	return leader && lostOf(warband, game, faction, draft, leader) ? leader : null;
}

/**
 * Who may take the lead from a fallen leader: a fighter that can lead and
 * stays, with the keywords it has before the renown roll – Death of a leader
 * comes in the first step of the aftermath.
 */
export function heirsOf(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft): FighterInstance[] {
	const fallen = fallenLeader(warband, game, faction, draft);
	if (!fallen) return [];
	return warband.fighters.filter((f) => f !== fallen && canLead(f, faction, game) && !lostOf(warband, game, faction, draft, f));
}

/** What a fighter's result costs as answered, such as a surgeon paid for; 0 where nothing is paid. */
function feeOf(draft: AftermathDraft, game: GameSystem, faction: Faction, instance: FighterInstance, at = battleAt(instance)): number {
	const resolution = injuryOf(draft, game, faction, instance, at);
	const answer = draft.surgeon[at.key];
	return resolution?.result.outcome === 'surgeon' && (answer === 'died' || answer === 'survived') ? (resolution.result.cost ?? 0) : 0;
}

/** What the hires of the battle cost together. */
export function hireFees(draft: AftermathDraft): number {
	return draft.hired.reduce((sum, h) => sum + h.fee, 0);
}

/**
 * The gold the warband has left before the battle's income – the purse less
 * what the warband is worth – less the hires' fees and what the answers
 * already spend at every roll but the one under `key`.
 */
export function goldLeft(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft, key: string): number {
	const rolls = exploreRolls(warband, game, faction, draft);
	const fees = (f: FighterInstance) => {
		const explore = rolls.get(f.instanceId);
		return (f.instanceId === key ? 0 : feeOf(draft, game, faction, f)) + (explore && explore.key !== key ? feeOf(draft, game, faction, f, explore) : 0);
	};
	const spent = warband.fighters.reduce((sum, f) => sum + fees(f), hireFees(draft));
	return purse(warband, game, faction) - warbandCost(warband, faction) - spent;
}

/** The score a row's roll needs on the die: the game's target, less 1 for each modifier that holds and what the underdog adds. */
export function scoreNeeded(row: AftermathRow, rules: Aftermath, draft: AftermathDraft): number {
	return (rules.roll?.target ?? 0) - Object.values(row.answers).filter(Boolean).length - (draft.underdog?.roll ?? 0);
}

/** The key a temporary injury that heals is answered under: the fighter and the result. */
export const healKey = (instanceId: string, injury: string) => `${instanceId}:${injury}`;

/** The fighters that came into the battle with a temporary injury, each with those injuries, in the warband's order. */
export function healingOf(warband: Warband): { instance: FighterInstance; injuries: string[] }[] {
	return warband.fighters.flatMap((instance) => {
		/* Only those it still has: one taken off on the back of its card heals nothing. */
		const injuries = (instance.temporary ?? []).filter((id) => instance.injuries?.includes(id));
		return instance.away !== 'dead' && injuries.length ? [{ instance, injuries }] : [];
	});
}

/** Who took part and was not taken out of action, by instance id. */
export function survivorsOf(draft: AftermathDraft): string[] {
	return draft.rows.filter((r) => r.tookPart && !draft.out.includes(r.instanceId)).map((r) => r.instanceId);
}

/** The marks the warband may give beyond the first, as the fighters that came through give them; none where the game has none. */
export function extraMarksOf(warband: Warband, rules: Aftermath, draft: AftermathDraft): { keyword: string; notes: string[] } {
	return rules.extraMarks?.(warband, survivorsOf(draft)) ?? { keyword: '', notes: [] };
}

/**
 * Why a row cannot be marked as well: no marks left, or the one mark open to
 * any fighter already taken by one without the keyword the further marks ask
 * for. Null where it can, or is marked already and can be unmarked.
 */
function markBlocked(row: AftermathRow, marks: string[], rows: AftermathRow[], extra: { keyword: string; notes: string[] }): string | null {
	if (marks.includes(row.instanceId)) return null;
	if (!row.tookPart) return 'Did not take part';
	const room = 1 + extra.notes.length;
	if (marks.length >= room) return room === 1 ? 'Another fighter is marked' : `Already ${room} marked`;
	const free = (id: string) => !rows.find((r) => r.instanceId === id)?.keywordIds.includes(extra.keyword);
	if (free(row.instanceId) && marks.some(free)) return `The second mark goes to a ${extra.keyword.toUpperCase()}`;
	return null;
}

/** The marks that stand, in the order given: one that no mark is left for any more, as a Drillmaster taken out of action leaves it, drops. */
export function marksOf(draft: AftermathDraft, extra: { keyword: string; notes: string[] }): string[] {
	return draft.marked.reduce<string[]>((kept, id) => {
		const row = draft.rows.find((r) => r.instanceId === id);
		return row && markBlocked(row, kept, draft.rows, extra) === null ? [...kept, id] : kept;
	}, []);
}

/** Why the row cannot be marked now, against the marks that stand. */
export function markReason(draft: AftermathDraft, row: AftermathRow, extra: { keyword: string; notes: string[] }): string | null {
	return markBlocked(row, marksOf(draft, extra), draft.rows, extra);
}

/** How many rolls a row makes: two for a marked fighter, one for the rest, none for one that did not take part. */
export function rollsOf(row: AftermathRow, marks: string[]): number {
	return row.tookPart ? (marks.includes(row.instanceId) ? 2 : 1) : 0;
}

/** The levels a row earns, as tapped, never more than its rolls. */
export function levelsEarned(row: AftermathRow, marks: string[]): number {
	return Math.min(row.levels, rollsOf(row, marks));
}

/**
 * The search party as it stands – who goes, how many encounters it may
 * resolve and why, and the encounters that stand – where the game sends one
 * out; null where it does not. Who took part and was not taken out of action
 * goes first, as the renown page leaves them. A fighter that earns no
 * experience has no row and goes by its keywords, as a Beast or a Thrall.
 */
export function explorationOf(
	warband: Warband,
	game: GameSystem,
	faction: Faction,
	draft: AftermathDraft
): { party: string[]; most: number; why: string | null; encounters: EncounterAnswer[] } | null {
	const explore = game.aftermath?.explore;
	if (!explore) return null;
	const candidates = warband.fighters
		.filter((f) => !f.away)
		.map((f) => {
			const row = draft.rows.find((r) => r.instanceId === f.instanceId);
			const type = faction.fighters.find((t) => t.id === f.fighterId);
			return {
				instanceId: f.instanceId,
				keywordIds: row?.keywordIds ?? (type ? keywordsOf(f, type, game) : []),
				tookPart: row?.tookPart ?? true,
				out: draft.out.includes(f.instanceId)
			};
		});
	const party = partyOf(explore, draft.explore, candidates);
	const { count, why } = explore.most(warband, party);
	return { party, most: count, why, encounters: encountersOf(draft.explore, party, count) };
}

/** What the search party found, as answered; null where the game sends none out. */
export function foundOf(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft): Finds | null {
	const explore = game.aftermath?.explore;
	const exploration = explorationOf(warband, game, faction, draft);
	if (!explore || !exploration) return null;
	const instanceOf = (id: string) => warband.fighters.find((f) => f.instanceId === id);
	const keywords = (id: string) => {
		const instance = instanceOf(id);
		const type = faction.fighters.find((f) => f.id === instance?.fighterId);
		return instance && type ? keywordsOf(instance, type, game) : [];
	};
	const finds = findsOf(explore, exploration.encounters, exploration.party, (id) => faction.wargear.find((w) => w.id === id)?.name ?? id, game.currency, keywords);
	/* What a counter does to the fighter it falls on: a fighter the game gives none of drops it, one it kills leaves the roster. */
	const running = new Map<string, number>();
	const experience = game.aftermath?.experience?.counter;
	for (const find of finds.fighters) {
		const instance = instanceOf(find.instanceId);
		const type = faction.fighters.find((f) => f.id === instance?.fighterId);
		if (!instance || !type) continue;
		find.counters = find.counters.flatMap(({ key, amount }) => {
			const held = (instance.tally?.[key] ?? 0) + (running.get(`${find.instanceId}:${key}`) ?? 0);
			if (key === experience && game.aftermath && neverEarns(game.aftermath, keywords(find.instanceId), ruleIdsOf(instance, type, faction, game))) return [];
			if (amount < 0 && held <= 0) return [];
			const outcome = amount > 0 ? game.injuries?.counter?.(instance, type, key, held + amount) : undefined;
			if (outcome && !outcome.counts) return [];
			const counted = outcome?.max === undefined ? amount : Math.min(amount, outcome.max - held);
			if (counted <= 0) return [];
			if (outcome?.dies) find.remove = true;
			running.set(`${find.instanceId}:${key}`, (running.get(`${find.instanceId}:${key}`) ?? 0) + counted);
			return [{ key, amount: counted }];
		});
	}
	finds.fighters = finds.fighters.filter(hasEffect);
	return finds;
}

/** The pieces of the stash given up on the exploration roll, such as an Ornate Key, that the stash still holds. */
export function spentOf(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft): string[] {
	const exploration = explorationOf(warband, game, faction, draft);
	const aids = exploration && game.aftermath?.explore ? game.aftermath.explore.aids(warband, exploration.party) : [];
	return draft.explore.spent.filter((id) => aids.some((a) => a.spend === id));
}

/**
 * What the battle brings in, the finds of the search party first: a counter
 * such as favour raised before the income is collected on it, the shards
 * delivered with the battle's, and the gold. A piece into the stash – found
 * by the search party or left by the scenario – raises the purse by its
 * price, and one given up on the exploration roll lowers it, so the gold left
 * stays where it was.
 */
export function earnedOf(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft) {
	const rules = game.aftermath!;
	const found = foundOf(warband, game, faction, draft);
	const tally = { ...warband.tally };
	for (const [key, amount] of Object.entries(found?.tally ?? {})) tally[key] = (tally[key] ?? 0) + amount;
	const raised = found ? { ...warband, tally } : warband;
	const earned = rules.income
		? rules.income(raised, game, draft.result, draft.shards + (found?.shards ?? 0), survivorsOf(draft), standingRaised(draft.underdog))
		: { tally, gold: 0, lines: [] };
	const spent = spentOf(warband, game, faction, draft);
	const kept = found ? found.gold + found.stash.reduce((sum, id) => sum + priceOf(id, faction), 0) - spent.reduce((sum, id) => sum + priceOf(id, faction), 0) : 0;
	const spoils = spoilsOf(game, draft);
	const left = spoils.reduce((sum, id) => sum + priceOf(id, faction), 0);
	return { ...earned, gold: purse(warband, game, faction) + earned.gold + kept + left, found, spoils };
}

/**
 * The fighter with what an encounter did to it: a characteristic changed for
 * good, as a level-0 advance naming the encounter; results
 * of the injury table it keeps, unless it has them already; an [injury] taken
 * away; levels.
 */
function withFind(fighter: FighterInstance, find: FighterFind, rules: Aftermath): FighterInstance {
	let next = fighter;
	if (find.stats.length) next = { ...next, advances: [...(next.advances ?? []), ...find.stats.map((s) => ({ level: 0, stat: s.key, bonus: s.bonus, source: find.source }))] };
	const held = [...(next.injuries ?? [])];
	for (const id of find.heal) {
		const at = held.indexOf(id);
		if (at >= 0) held.splice(at, 1);
	}
	for (const id of find.injuries) if (!held.includes(id)) held.push(id);
	if (find.heal.length || find.injuries.length) next = { ...next, injuries: held };
	if (find.counters.length) {
		const tally = { ...next.tally };
		for (const { key, amount } of find.counters) tally[key] = Math.max(0, (tally[key] ?? 0) + amount);
		next = { ...next, tally };
	}
	return find.levels > 0 ? rules.gainLevels(next, find.levels) : next;
}

/**
 * The warband with the battle's injuries, levels, income and history line
 * written in. A fighter that missed this battle with an injury is back for the
 * next. The injury comes first, as the aftermath rolls it first: a level of
 * renown it brings is there before the roll's, and a fighter that dies
 * earns none. A dead fighter leaves the roster, its bought wargear going to the
 * stash where the roll recovered it – or, dying at the surgeon's, always; a
 * dead leader stays, marked dead, only where the game has no one take its
 * place, and elsewhere the fighter picked takes the lead. The hires' fees and a surgeon's come off the gold, robbery
 * takes what the fighter bought, and a capture or a missed battle marks it.
 * A single-use piece used up is struck before any of it, so a dead fighter
 * leaves none to the stash; a roll it asked for that brought an injury adds
 * that injury to a fighter that lives, unless it has it already. A unique
 * piece the opponent stole is struck before the injury as well. What the
 * search party found comes in with the income (`earnedOf`); what an encounter
 * does to the fighter it picked, its injury roll included, comes after the
 * fighter's renown, as exploring follows the renown roll; a fighter it brings
 * joins last, with one a stronghold upgrade's tally brings, and what it leaves
 * for the next battle replaces what the battle before left. The battle ends
 * the searches made since the one before, whether or not it goes into the
 * history.
 */
export function applyAftermath(warband: Warband, game: GameSystem, faction: Faction, draft: AftermathDraft, at = new Date()): Warband {
	const rules = game.aftermath;
	if (!rules) return warband;
	const earned = earnedOf(warband, game, faction, draft);
	const marks = marksOf(draft, extraMarksOf(warband, rules, draft));
	const record = battleRecord(draft, at);
	const heir = heirsOf(warband, game, faction, draft).find((f) => f.instanceId === draft.successor)?.instanceId ?? null;
	const rows = new Map(draft.rows.map((r) => [r.instanceId, r]));
	/* What leaves the warband's worth – a fighter, what it carried – leaves the
	   purse with it, so the gold left stays where it was; a fee comes off the
	   gold left. */
	let spent = hireFees(draft);
	const effects = activeEffects(warband, faction);
	/* A piece given up on the exploration roll leaves the stash, one copy each. */
	const stash = [...(warband.stash ?? [])];
	for (const id of spentOf(warband, game, faction, draft)) {
		const at = stash.indexOf(id);
		if (at >= 0) stash.splice(at, 1);
	}
	stash.push(...(earned.found?.stash ?? []), ...earned.spoils);
	const rolls = exploreRolls(warband, game, faction, draft);
	/* A roll on the injury table as answered, the battle's or an encounter's: the fighter as it comes out of it, or null where it leaves the roster. */
	const injure = (fighter: FighterInstance, type: Fighter, roll: InjuryAt): FighterInstance | null => {
		const resolution = injuryOf(draft, game, faction, fighter, roll);
		if (!resolution || !game.injuries) return fighter;
		const { outcome } = resolution.result;
		const surgeon = outcome === 'surgeon' ? draft.surgeon[roll.key] : undefined;
		spent += feeOf(draft, game, faction, fighter, roll);
		const dies = diesOf(draft, game, faction, fighter, roll);
		let hurt = game.injuries.apply(fighter, type, faction, rolledAt(draft, fighter, roll)!);
		const { result } = resolution;
		if (game.injuries.duration && draft.temporary[roll.key] && result.type === 'injury' && hurt.injuries?.includes(result.id) && !hurt.temporary?.includes(result.id)) {
			hurt = { ...hurt, temporary: [...(hurt.temporary ?? []), result.id] };
		}
		const carried = hurt.wargear.reduce((sum, piece) => sum + priceOf(piece, faction), 0);
		if (dies && staysDead(game, type)) return { ...hurt, away: 'dead' };
		if (dies) {
			const kept = surgeon === 'died' || (!!game.injuries.salvage && draft.recovered[roll.key]);
			if (kept) stash.push(...hurt.wargear);
			spent += recruitCost(type, effects) + (kept ? 0 : carried);
			return null;
		}
		if (outcome === 'robbed') {
			spent += carried;
			return { ...hurt, wargear: [] };
		}
		if (outcome === 'captured' || outcome === 'miss-next-battle') return { ...hurt, away: outcome };
		return hurt;
	};
	const fighters = warband.fighters.flatMap((before): FighterInstance[] => {
		const { away, ...back } = before;
		let fighter: FighterInstance = away === 'miss-next-battle' ? back : before;
		const id = fighter.instanceId;
		const used = draft.used[id] ?? [];
		if (used.length) {
			spent += used.reduce((sum, index) => sum + priceOf(fighter.wargear[index], faction), 0);
			fighter = { ...fighter, wargear: fighter.wargear.filter((_, index) => !used.includes(index)) };
		}
		if (draft.out.includes(id) && draft.stolen[id]) {
			const taken = stealable(fighter, faction, rules).map((w) => w.id);
			spent += taken.reduce((sum, piece) => sum + priceOf(piece, faction), 0);
			fighter = { ...fighter, wargear: fighter.wargear.filter((piece) => !taken.includes(piece)) };
		}
		const row = rows.get(id);
		if (row && rules.experience?.before) fighter = rules.experience.before(fighter);
		const type = faction.fighters.find((f) => f.id === before.fighterId);
		if (type) {
			const hurt = injure(fighter, type, battleAt(fighter));
			if (!hurt) return [];
			if (hurt.away === 'dead') return [hurt];
			fighter = hurt;
		}
		for (const index of used) {
			const roll = rules.afterUse?.find((r) => r.wargear === before.wargear[index]);
			const held = fighter.injuries ?? [];
			if (roll && draft.afterUse[usedKey(id, index)] && !held.includes(roll.injury)) fighter = { ...fighter, injuries: [...held, roll.injury] };
		}
		if (id === heir) fighter = { ...fighter, leader: true };
		const levels = row ? levelsEarned(row, marks) : 0;
		if (levels > 0) fighter = rules.gainLevels(fighter, levels);
		const counter = rules.experience?.counter;
		if (counter && row?.tookPart && row.earned > 0) {
			const tally = fighter.tally ?? {};
			fighter = { ...fighter, tally: { ...tally, [counter]: (tally[counter] ?? 0) + row.earned } };
		}
		const heals = (fighter.temporary ?? []).filter((injury) => draft.healed.includes(healKey(id, injury)));
		if (heals.length) {
			const temporary = fighter.temporary!.filter((injury) => !heals.includes(injury));
			const injuries = [...(fighter.injuries ?? [])];
			for (const injury of heals) {
				const at = injuries.indexOf(injury);
				if (at >= 0) injuries.splice(at, 1);
			}
			const { temporary: _temporary, ...rest } = fighter;
			fighter = { ...rest, injuries, ...(temporary.length ? { temporary } : {}) };
		}
		/* Exploring comes after renown: what an encounter does to the fighter it picked, then the injury roll it asked. */
		for (const find of earned.found?.fighters.filter((f) => f.instanceId === id) ?? []) {
			if (find.remove && type) {
				spent += recruitCost(type, effects) + fighter.wargear.reduce((sum, piece) => sum + priceOf(piece, faction), 0);
				return [];
			}
			fighter = withFind(fighter, find, rules);
		}
		const roll = rolls.get(id);
		if (roll && type) {
			const hurt = injure(fighter, type, roll);
			if (!hurt) return [];
			fighter = hurt;
		}
		return [fighter];
	});
	const { finds: _finds, next: _next, ...rest } = warband;
	let applied: Warband = withPurse(
		{
			...rest,
			tally: earned.tally,
			...(stash.length || warband.stash ? { stash } : {}),
			...(record ? { history: [...(warband.history ?? []), record] } : {}),
			...(earned.found?.next.length ? { next: earned.found.next } : {}),
			fighters
		},
		faction,
		earned.gold - spent
	);
	/* A fighter an encounter or an upgrade's tally brings joins last, its characteristics set as level-0 advances naming the encounter; one that comes for nothing raises the purse by its cost. */
	const tallied = tallyRecruits(tallySteps(warband, game, faction, !!record, draft.seize, draft.collect)).map((r) => ({ ...r, free: true, set: {} }));
	for (const recruit of [...(earned.found?.recruits ?? []), ...tallied]) {
		const type = faction.fighters.find((f) => f.id === recruit.fighterId);
		if (!type) continue;
		const known = new Set(applied.fighters.map((f) => f.instanceId));
		applied = withFighter(applied, recruit.fighterId, faction, game);
		const advances = advancesSetting({ instanceId: '', fighterId: type.id, name: '', wargear: [] }, type, effects, recruit.set, recruit.source);
		applied = {
			...applied,
			...(recruit.free ? { gold: (applied.gold ?? 0) + recruitCost(type, effects) } : {}),
			fighters: applied.fighters.map((f) => (known.has(f.instanceId) || !advances.length ? f : { ...f, advances: [...(f.advances ?? []), ...advances] }))
		};
	}
	applied = applyHoldings(applied, game, faction, warband, draft.result, !!record, draft.seize, draft.collect, earned.found?.holdings);
	return disbandedAfter(applied, faction, game, leaderOf(warband, faction));
}
