/**
 * Who never gains a campaign counter: by a keyword, such as Wyrdcry's THRALL,
 * or by a rule the fighter has, such as Black Death City's Hollow Existence.
 * A rule counts by its `id`, from the fighter's scroll, its levels and its
 * injuries, as the card lists them.
 */
import type { Aftermath, Counter, Faction, Fighter, FighterInstance, GameSystem } from './types';

/** The ids of the rules the fighter has now: its own, and what its levels and injuries give it. */
export function ruleIdsOf(instance: FighterInstance, fighter: Fighter, faction: Faction, game: GameSystem): string[] {
	const advanced = game.advancement?.effects(instance, fighter, faction).rules ?? [];
	const injured = game.injuries?.effects(instance, fighter, faction).rules ?? [];
	return [...new Set([...fighter.rules, ...advanced, ...injured].flatMap((r) => (r.id ? [r.id] : [])))];
}

/** Whether the aftermath asks the fighter nothing: a keyword in `excluded`, or a rule in `excludedBy`. */
export function neverEarns(rules: Pick<Aftermath, 'excluded' | 'excludedBy'>, keywordIds: string[], ruleIds: string[]): boolean {
	return keywordIds.some((k) => rules.excluded.includes(k)) || ruleIds.some((r) => rules.excludedBy?.includes(r) ?? false);
}

/** Whether the fighter gains a counter: one with its own `excluded` asks the keywords only, any other follows the aftermath. */
export function gainsCounter(counter: Counter, aftermath: Aftermath | undefined, keywordIds: string[], ruleIds: string[]): boolean {
	if (counter.excluded) return !counter.excluded.some((k) => keywordIds.includes(k));
	return !aftermath || !neverEarns(aftermath, keywordIds, ruleIds);
}
