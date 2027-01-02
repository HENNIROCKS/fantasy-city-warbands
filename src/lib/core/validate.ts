/**
 * The checks every game system shares. Each returns what it found rather than
 * stopping at the first problem, so a warband being built can show all of them
 * at once.
 *
 * An issue is one of two kinds. `missing` is a warband not finished yet – no
 * leader, too few henchmen, a choice still open – and is simply where building
 * stands. `excess` is a warband that has gone too far – over budget, over a
 * limit – and the building steps never let it happen: they try each change
 * against these checks first and refuse the ones that would bring a new excess.
 */

import { LEADER, activeEffects, isGrouped, limitOf } from './effects';
import { canLead, keywordsOf, lostLeader, recruitedLeader } from './leader';
import { findIssues } from './finds';
import { chosenOptions, fighterCost, fighterName, offeredOptions, openedTo, pickOf, purse, warbandSize } from './warband';
import type { Faction, Fighter, FighterChoice, GameSystem, Issue, Span, Warband } from './types';

function describe(span: Span): string {
	if (span.max === null) return `at least ${span.min}`;
	if (span.min === span.max) return `exactly ${span.min}`;
	return `${span.min}-${span.max}`;
}

/**
 * What a fighter's choice asks for, named so it does not read as the fighter
 * itself missing: `choose one magical ability`, or for a roll the table it is
 * rolled on.
 */
function asked(choice: FighterChoice, pick: number, tooMany: boolean): string {
	const count = pick === 1 ? 'one' : String(pick);
	if (choice.roll) {
		const results = pick === 1 ? 'result' : 'results';
		return `enter ${tooMany ? `only ${count}` : pick === 1 ? 'the' : count} ${results} rolled on the ${choice.roll}`;
	}
	const noun = choice.noun ?? { one: 'option', many: 'options' };
	return `choose ${tooMany ? 'only ' : ''}${count} ${pick === 1 ? noun.one : noun.many}`;
}

/** Whether a count falls short of a span, exceeds it, or neither. */
function compare(count: number, span: Span): 'missing' | 'excess' | null {
	if (count < span.min) return 'missing';
	if (span.max !== null && count > span.max) return 'excess';
	return null;
}

/**
 * What the warband has spent: every fighter's cost, everything they carry and
 * everything in its stash.
 */
export function warbandCost(warband: Warband, faction: Faction): number {
	const effects = activeEffects(warband, faction);
	const wargear = new Map(faction.wargear.map((w) => [w.id, w]));

	let total = 0;
	for (const instance of warband.fighters) total += fighterCost(instance, faction, effects);
	for (const id of warband.stash ?? []) total += wargear.get(id)?.cost ?? 0;
	return total;
}

export function validate(warband: Warband, game: GameSystem, faction: Faction): Issue[] {
	if (warband.game !== game.id || warband.factionId !== faction.id || faction.game !== game.id) {
		const message = `${warband.factionId} is not a faction of ${game.name}.`;
		return [{ code: 'unknown-faction', kind: 'excess', message, short: 'Unknown faction' }];
	}

	const issues: Issue[] = [];
	const fighters = new Map(faction.fighters.map((f) => [f.id, f]));
	const effects = activeEffects(warband, faction);

	const cost = warbandCost(warband, faction);
	const gold = purse(warband, game, faction);
	if (cost > gold) {
		issues.push({
			code: 'over-budget',
			kind: 'excess',
			message: `${cost} ${game.currency} spent of ${gold} ${game.currency}.`,
			short: `Not enough ${game.currency}`
		});
	}

	const count = warbandSize(warband, faction);
	const size = compare(count, faction.size);
	if (size) {
		issues.push({
			code: 'size',
			kind: size,
			message: `A warband has ${describe(faction.size)} fighters, this one ${count === warband.fighters.length ? 'has' : 'counts as'} ${count}.`,
			short: size === 'excess' ? 'Warband full' : 'Too few fighters'
		});
	}

	/* Who counts towards the limits, each with the keywords it counts under: a
	   dead leader still on the roster counts for nothing, and a fighter that
	   took the lead counts as a LEADER. */
	const resolved: { fighter: Fighter; keywords: string[] }[] = [];
	/* Who carries a piece an upgrade opens to them beyond their own lists, by its id. */
	const carriedOpen = new Map<string, { keyword: string; most: number; source: string; instanceId: string }[]>();
	const successor = warband.fighters.find((f) => f.leader);
	/* Who has each option of a unique choice, by its id. */
	const held = new Map<string, string>();
	/** How many picks the gathering holds under each choice with an `across`, by the choice's id. */
	const acrossHeld = new Map<string, number>();
	for (const instance of warband.fighters) {
		const fighter = fighters.get(instance.fighterId);
		if (!fighter) {
			issues.push({
				code: 'unknown-fighter',
				kind: 'excess',
				message: `${instance.fighterId} is not a fighter of ${faction.name}.`,
				short: 'Unknown fighter',
				instanceId: instance.instanceId
			});
			continue;
		}
		if (!(instance.away === 'dead' && recruitedLeader(instance, faction))) {
			/* Where the game has it so, it gives up the keyword it took the lead with, and counts as a LEADER only. */
			const kept = instance.leader && game.succession?.replaces ? fighter.keywords.filter((k) => k !== game.succession!.keyword) : fighter.keywords;
			resolved.push({ fighter, keywords: instance.leader && !kept.includes(LEADER) ? [...kept, LEADER] : kept });
		}

		const opened = openedTo(warband, game, faction, fighter);
		const allowed = new Set([...fighter.wargear, ...opened.map((o) => o.wargear)]);
		for (const o of opened.filter((o) => instance.wargear.includes(o.wargear))) carriedOpen.set(o.wargear, [...(carriedOpen.get(o.wargear) ?? []), { ...o, instanceId: instance.instanceId }]);
		for (const id of instance.wargear) {
			if (!allowed.has(id)) {
				const name = faction.wargear.find((w) => w.id === id)?.name ?? id;
				issues.push({
					code: 'wargear-not-allowed',
					kind: 'excess',
					message: `${fighter.name} cannot be given ${name}.`,
					short: 'Not allowed',
					instanceId: instance.instanceId
				});
			}
		}

		/* What a pick brings, a mutation's weapon or a keyword, is held like the profile's own. */
		const chosen = chosenOptions(instance, fighter);
		const brought = chosen.flatMap((o) => o.gear ?? []);
		const gained = chosen.flatMap((o) => o.keywords ?? []).filter((k) => !fighter.keywords.includes(k));
		const holding =
			brought.length || gained.length ? { ...fighter, gear: [...fighter.gear, ...brought], keywords: [...fighter.keywords, ...gained] } : fighter;
		for (const refused of game.carry?.(holding, faction, instance.wargear) ?? []) {
			issues.push({ code: 'wargear-carry', kind: 'excess', ...refused, instanceId: instance.instanceId });
		}

		const unique = instance.wargear.filter((id) => faction.wargear.find((w) => w.id === id)?.unique);
		if (unique.length > 1) {
			issues.push({
				code: 'wargear-unique',
				kind: 'excess',
				message: `${fighter.name} can bear only one of ${unique.map((id) => faction.wargear.find((w) => w.id === id)?.name ?? id).join(', ')}.`,
				short: 'Bears one already',
				instanceId: instance.instanceId
			});
		}

		const picked = instance.picks ?? [];
		const offered = new Set(offeredOptions(fighter).map((o) => o.id));
		/* An option of a `repeat` choice may stand in the picks as often as it is picked. */
		const repeated = new Set((fighter.choices ?? []).filter((c) => c.repeat).flatMap((c) => c.options.map((o) => o.id)));
		/* A pick no choice offers, or one picked twice outside a `repeat` choice, is one too many for the first choice. */
		const stray = picked.some((id, i) => !offered.has(id) || (picked.indexOf(id) !== i && !repeated.has(id)));
		for (const [i, choice] of (fighter.choices ?? []).entries()) {
			const options = new Set(choice.options.map((o) => o.id));
			const valid = picked.filter((id) => options.has(id) && !choice.given?.includes(id));
			const count = choice.repeat ? valid.length : new Set(valid).size;
			const pick = pickOf(choice, instance, fighter);
			const tooMany = count > pick || (i === 0 && stray);
			if (tooMany || (count < pick && !choice.optional)) {
				issues.push({
					code: 'fighter-choice',
					kind: tooMany ? 'excess' : 'missing',
					message: `${fighter.name}: ${asked(choice, pick, tooMany)}.`,
					short: tooMany ? `Pick ${pick} only` : 'Choice open',
					instanceId: instance.instanceId
				});
			}
		}

		/* An option that asks for a keyword the fighter does not carry, as Skitter does of a Plasm model. Its type's keywords
		   count too: a Champion that assumed command keeps the Kingsguard it was recruited with. */
		const carried = [...keywordsOf(instance, fighter, game), ...fighter.keywords];
		for (const option of chosenOptions(instance, fighter).filter((o) => o.only && !o.only.some((k) => carried.includes(k)))) {
			const names = option.only!.map((k) => k[0].toUpperCase() + k.slice(1)).join(' or ');
			issues.push({
				code: 'option-only',
				kind: 'excess',
				message: `${fighter.name}: ${option.name} needs the ${names} keyword.`,
				short: `${option.name} needs ${names}`,
				instanceId: instance.instanceId
			});
		}

		/* The picks the warband may give in all, counted fighter after fighter, alive. */
		for (const choice of instance.away === 'dead' ? [] : (fighter.choices ?? []).filter((c) => c.id && c.across !== undefined)) {
			const mine = picked.filter((id) => choice.options.some((o) => o.id === id) && !choice.given?.includes(id)).length;
			const total = (acrossHeld.get(choice.id!) ?? 0) + mine;
			acrossHeld.set(choice.id!, total);
			if (mine && total > choice.across!) {
				const noun = choice.noun ?? { one: 'option', many: 'options' };
				issues.push({
					code: 'across',
					kind: 'excess',
					message: `${fighter.name}: the warband may give ${choice.across} ${choice.across === 1 ? noun.one : noun.many} only.`,
					short: 'None left',
					instanceId: instance.instanceId
				});
			}
		}

		/* No Duplicates: an option of a unique choice is the first fighter's that has it, alive. */
		for (const choice of instance.away === 'dead' ? [] : (fighter.choices ?? []).filter((c) => c.unique)) {
			for (const option of choice.options.filter((o) => picked.includes(o.id) || choice.given?.includes(o.id))) {
				const holder = held.get(option.id);
				if (holder) {
					issues.push({
						code: 'duplicate-pick',
						kind: 'excess',
						message: `${fighter.name}: ${option.name} is ${holder}'s already.`,
						short: 'Taken',
						instanceId: instance.instanceId
					});
				} else held.set(option.id, fighterName(instance, faction));
			}
		}

		const start = game.campaign?.start?.(fighter, faction);
		if (start && instance.tally?.[start.key] === undefined) {
			const counter = game.campaign?.fighter.find((c) => c.key === start.key)?.label.toLowerCase() ?? start.key;
			issues.push({
				code: 'start-roll',
				kind: 'missing',
				message: `${fighter.name}: enter the d${start.die} rolled for its starting ${counter}.`,
				short: 'Roll open',
				instanceId: instance.instanceId
			});
		}
	}

	/* What an upgrade opens beyond a fighter's lists goes to as many as it says; the Armourer's Full-plate to three henchmen. */
	for (const [id, carriers] of carriedOpen) {
		const most = Math.max(...carriers.map((c) => c.most));
		if (carriers.length <= most) continue;
		const { keyword, source } = carriers[0];
		const name = faction.wargear.find((w) => w.id === id)?.name ?? id;
		issues.push({
			code: 'wargear-opened',
			kind: 'excess',
			message: `${name}: with the ${source}, ${most} ${keyword.toUpperCase()} ${most === 1 ? 'fighter' : 'fighters'} may carry it, ${carriers.length} do.`,
			short: `Only ${most} with the ${source}`
		});
	}

	for (const wargear of faction.wargear) {
		if (wargear.rare === undefined) continue;
		const count = warband.fighters.filter((f) => f.wargear.includes(wargear.id)).length;
		if (count <= wargear.rare) continue;
		issues.push({
			code: 'wargear-rare',
			kind: 'excess',
			message: `${wargear.name}: ${wargear.rare} ${wargear.rare === 1 ? 'fighter' : 'fighters'} of the warband may carry it, ${count} do.`,
			short: `Only ${wargear.rare} per warband`
		});
	}

	for (const fighter of faction.fighters) {
		const count = resolved.filter((r) => r.fighter.id === fighter.id).length;
		const isLeader = fighter.keywords.includes(LEADER);
		/* A fighter that took the lead leaves no place for another leader. */
		const ruled = successor && isLeader && !game.succession?.replaces;
		const { limit, source } = ruled ? { limit: { min: 0, max: 0 }, source: null } : limitOf(fighter, effects);
		const kind = compare(count, limit);
		if (!kind) continue;

		let message = `${fighter.name}: ${describe(limit)}${source ? ` with ${source}` : ''}, this warband has ${count}.`;
		let short = kind === 'excess' ? 'Limit reached' : `${fighter.name} needed`;
		const lost = game.succession && kind === 'missing' && isLeader && lostLeader(warband);
		const heir = lost && warband.fighters.some((f) => canLead(f, faction, game));
		if (ruled) {
			message = `${fighter.name}: ${successor.name.trim() || 'a fighter'} leads the warband in its place.`;
			short = 'Already led';
		} else if (heir && game.succession) {
			message = `No leader: a ${game.succession.keyword.toUpperCase()} takes the lead on the back of its card.`;
			short = 'No leader';
		} else if (lost && game.succession && warband.disbanded) {
			message = game.succession.none;
			short = 'Disbanded';
		} else if (lost && game.succession) {
			/* Taken back from disbanding, or brought in without it: the warband builds on. */
			message = game.succession.recruits ? game.succession.none : `No leader: recruit a ${game.succession.keyword.toUpperCase()} to take the lead.`;
			short = 'No leader';
		} else if (source && limit.max === 0) {
			message = `${fighter.name} cannot be recruited with ${source}.`;
			short = `Not with ${source}`;
		} else if (source && kind === 'missing' && fighter.keywords.includes('leader')) {
			message = `${source}: the warband must be led by a ${fighter.name}.`;
		}
		issues.push({ code: 'fighter-limit', kind, message, short });
	}

	const leading = warband.fighters.filter((f) => f.leader);
	if (leading.length > 1) {
		issues.push({
			code: 'leaders',
			kind: 'excess',
			message: `One fighter leads the warband in its leader's place, this warband has ${leading.length}: ${leading.map((f) => f.name.trim() || 'Unnamed fighter').join(', ')}.`,
			short: 'Already led'
		});
	}

	for (const group of game.groups) {
		const count = resolved.filter((r) => r.keywords.includes(group.keyword) && isGrouped(r.fighter.id, effects)).length;
		const kind = compare(count, group.limit);
		if (!kind) continue;
		issues.push({
			code: 'group-limit',
			kind,
			message: `${group.label}: ${describe(group.limit)}, this warband has ${count}.`,
			short: kind === 'excess' ? `${group.label} full` : `${group.label} needed`
		});
	}

	for (const ratio of faction.ratios ?? []) {
		const count = resolved.filter((r) => r.keywords.includes(ratio.keyword)).length;
		const per = resolved.filter((r) => r.keywords.includes(ratio.per)).length;
		if (count <= ratio.max * per) continue;
		const [many, one] = [ratio.keyword, ratio.per].map((k) => k.replaceAll('-', ' ').toUpperCase());
		issues.push({
			code: 'ratio',
			kind: 'excess',
			message: `${ratio.rule}: at most ${ratio.max} ${many} for each ${one}, this warband has ${count} to ${per}.`,
			short: `${ratio.max} ${many} per ${one}`
		});
	}

	issues.push(...(game.advancement?.check?.(warband, faction) ?? []));

	for (const choice of faction.choices) {
		const picked = warband.picks[choice.id] ?? [];
		const options = new Set(choice.options.map((o) => o.id));
		const valid = new Set(picked.filter((id) => options.has(id)));
		const tooMany = valid.size > choice.pick || valid.size !== picked.length;
		if (tooMany || valid.size < choice.pick) {
			issues.push({
				code: 'choice',
				kind: tooMany ? 'excess' : 'missing',
				message: `${choice.name}: pick ${choice.pick}, ${valid.size} picked.`,
				short: tooMany ? `Pick ${choice.pick} only` : `${choice.name} open`
			});
		}
	}

	issues.push(...findIssues(warband, game, faction));

	return issues;
}

/**
 * The first excess a change would bring that the warband does not have yet, or
 * null where the change keeps it within its limits. Excesses already there –
 * a warband saved before a limit was known – do not block every other change;
 * one more of the same, on another fighter or a second time, does – also
 * where a piece moved to that fighter takes the excess along with it.
 */
export function newExcess(before: Issue[], after: Warband, game: GameSystem, faction: Faction): Issue | null {
	const key = (i: Issue) => `${i.code}|${i.instanceId ?? ''}|${i.message}`;
	const known = new Map<string, number>();
	for (const i of before) if (i.kind === 'excess') known.set(key(i), (known.get(key(i)) ?? 0) + 1);
	for (const i of validate(after, game, faction)) {
		if (i.kind !== 'excess') continue;
		const left = known.get(key(i)) ?? 0;
		if (!left) return i;
		known.set(key(i), left - 1);
	}
	return null;
}
