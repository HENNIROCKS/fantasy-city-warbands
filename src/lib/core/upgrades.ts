/**
 * Upgrading a fighter after a battle, as Clan Moulder's Flesh-Moulding has it:
 * an attempt is paid for and rolled, and brings nothing, an upgrade or the end
 * of the fighter. The roll is made at the table; the app is told the dice,
 * counts the upgrades into it and writes down what comes of it.
 */

import { findsOf } from './finds';
import { dismiss } from './manage';
import type { Faction, Fighter, FighterInstance, GameSystem, Rule, UpgradeOption, Upgrading, Warband } from './types';
import { purse, withPurse } from './warband';
import { warbandCost } from './validate';

/** An attempt on the back of a card: the dice as rolled, and the upgrade picked where it brings one. */
export interface UpgradeAttempt {
	dice: number;
	upgrade: string | null;
}

/** The result a dice comes to on a fighter with these upgrades: two copies of one count once, and a 1 stays a 1. */
export function upgradeResult(rules: Upgrading, held: string[], dice: number) {
	const total = dice === 1 ? 1 : dice + new Set(held).size;
	return { total, result: rules.results.filter((r) => r.from <= total).at(-1) ?? rules.results[0] };
}

/** Why the fighter cannot have the upgrade, or null where it can. */
export function upgradeRefused(option: UpgradeOption, held: string[]): string | null {
	const copies = held.filter((id) => id === option.id).length;
	if (copies >= (option.again ? 2 : 1)) return option.again ? 'Already taken twice' : 'Already taken';
	return null;
}

/** Why no attempt can be made on the fighter now, or null where one can. */
export function attemptBlocked(warband: Warband, instance: FighterInstance, rules: Upgrading, faction: Faction, game: GameSystem): string | null {
	const since = findsOf(warband);
	if (!since) return 'After the first battle in the battle history.';
	if (instance.away === 'dead' || instance.away === 'captured') return 'Not while the fighter is gone.';
	if (since.upgraded?.includes(instance.instanceId)) return 'Attempted since the last battle – again after the next one.';
	const left = purse(warband, game, faction) - warbandCost(warband, faction);
	if (left < rules.cost) return `Costs ${rules.cost} ${game.currency}, the warband has ${Math.max(0, left)} ${game.currency} left.`;
	return null;
}

/** The warband after the attempt: paid for, marked as made since the battle, and the upgrade on the fighter or the fighter off the roster. */
export function applyAttempt(warband: Warband, instanceId: string, attempt: UpgradeAttempt, faction: Faction, game: GameSystem): Warband {
	const instance = warband.fighters.find((f) => f.instanceId === instanceId);
	const rules = faction.fighters.find((f) => f.id === instance?.fighterId)?.upgrading;
	const since = findsOf(warband);
	if (!instance || !rules || !since) return warband;
	const { result } = upgradeResult(rules, instance.upgrades ?? [], attempt.dice);
	const paid: Warband = {
		...withPurse(warband, faction, purse(warband, game, faction) - rules.cost),
		finds: { ...since, upgraded: [...(since.upgraded ?? []), instanceId] }
	};
	if (result.outcome === 'lost') {
		const { key, amount } = rules.gain;
		const left = dismiss(paid, faction, game, instanceId, instance.wargear.map((_, i) => i));
		return { ...left, tally: { ...left.tally, [key]: (left.tally?.[key] ?? 0) + amount } };
	}
	if (result.outcome !== 'upgrade' || !attempt.upgrade) return paid;
	const upgrades = [...(instance.upgrades ?? []), attempt.upgrade];
	return { ...paid, fighters: paid.fighters.map((f) => (f.instanceId === instanceId ? { ...f, upgrades } : f)) };
}

/** What the fighter's upgrades do to its card. An id its type does not offer does nothing. */
export function upgradeEffects(instance: FighterInstance, fighter: Fighter) {
	const held = instance.upgrades ?? [];
	const options = (fighter.upgrading?.options ?? []).filter((o) => held.includes(o.id));
	const twice = (o: UpgradeOption) => !!o.again && held.filter((id) => id === o.id).length > 1;
	return {
		rules: options.flatMap((o): Rule[] => [{ name: o.name, text: twice(o) ? o.again!.text : o.text }, ...(o.gives ? [o.gives] : [])]),
		stats: options.flatMap((o) => Object.entries(o.bonus ?? {}).map(([stat, bonus]) => ({ stat, bonus, source: o.name }))),
		weaponRules: options.flatMap((o) => (twice(o) && o.again!.weapon) || o.weapon || []),
		strips: options.flatMap((o) => o.strips ?? [])
	};
}
