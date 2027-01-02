/**
 * Black Death City's advancement, step 3 of the aftermath (Playtest v1.21,
 * p. 175): each rank a fighter reaches beyond the one it was recruited at
 * brings an advancement roll, spent on the back of its card. The d6 is tapped
 * first, then only what it gives can be picked: Initiative or Willpower, Move,
 * Life, Blade or Bow, or – Fated – a skill, a signature spell or any of those.
 * Beasts and fighters with Hollow Existence never gain ranks.
 */

import type { Advance, AdvanceEffects, Advancement, Faction, Fighter, FighterInstance, LevelOffer, LevelRule, OpenLevel, StatDef, Warband } from '$lib/core/types';

import { neverEarns } from '$lib/core/earns';
import ranks from '$lib/rules/black-death-city/ranks.json';

/**
 * A skill table as the data writes it: `keywords` are those a fighter needs
 * for it, none for any fighter, and `leaders` keeps it to Leaders and
 * Champions. A skill with `only` can only be picked for a fighter with one of
 * those keywords, one with `blackRot` stops the levels at its `max`, and one
 * with `weapons` changes a figure of the weapons it names, as Marksman does.
 */
export interface SkillTable {
	id: string;
	name: string;
	keywords?: string[];
	leaders?: boolean;
	skills: { id: string; name: string; text: string; only?: string[]; blackRot?: { max: number }; weapons?: WeaponSkill }[];
}

/**
 * What a skill always does to a figure of the fighter's weapons: those of a
 * `kind`, or the one piece `wargear`; only those with the weapon trait
 * `trait`, none with `except`. `by` is how far the figure improves: a range
 * in inches grows, Attacks grow, Rend grows more negative, and with `part`
 * `critical` only the Critical Damage after the slash grows. A figure the
 * skill cannot move, such as a critical of `–`, stays as printed.
 */
export interface WeaponSkill {
	kind?: 'melee' | 'ranged';
	wargear?: string;
	trait?: string;
	except?: string;
	stat: 'range' | 'attacks' | 'rend' | 'damage';
	part?: 'critical';
	by: number;
}

/** A figure improved by `by`: `24"` → `27"`, `-1` → `-2`, `–` → `-1`, `1/d3` → `1/d3+1`; null where it does not read as one. */
export function improved(value: string, skill: Pick<WeaponSkill, 'stat' | 'part' | 'by'>): string | null {
	const { stat, part, by } = skill;
	if (stat === 'range') {
		const [, inches] = value.match(/^(\d+)"$/) ?? [];
		return inches ? `${Number(inches) + by}"` : null;
	}
	if (stat === 'attacks') return /^\d+$/.test(value) ? String(Number(value) + by) : null;
	if (stat === 'rend') {
		if (value === '–') return `-${by}`;
		const [, rend] = value.match(/^-(\d+)$/) ?? [];
		return rend ? `-${Number(rend) + by}` : null;
	}
	if (part !== 'critical') return null;
	const [, hit, crit] = value.match(/^([^/]+)\/(.+)$/) ?? [];
	if (!crit) return null;
	if (/^\d+$/.test(crit)) return `${hit}/${Number(crit) + by}`;
	const [, dice, plus] = crit.match(/^(d\d+)(?:\+(\d+))?$/) ?? [];
	return dice ? `${hit}/${dice}+${Number(plus ?? 0) + by}` : null;
}

/** The rank a fighter's experience gives it, 1 to 20. */
export function rankOf(experience: number): number {
	return ranks.ranks.filter((from) => experience >= from).length;
}

/** The advancement roll's d6, as the table prints it. */
const ROLL: NonNullable<LevelOffer['roll']> = {
	label: 'Advancement roll · D6',
	results: [
		{ roll: '1', name: 'Wits', text: "Increase the fighter's Initiative value or Willpower value by 1.", stats: ['initiative', 'willpower'], rules: false },
		{ roll: '2', name: 'Speed', text: "Increase the fighter's Move value by 1.", stats: ['move'], rules: false },
		{ roll: '3–4', name: 'Constitution', text: "Increase the fighter's Life value by 1.", stats: ['life'], rules: false },
		{ roll: '5', name: 'Combat Prowess', text: "Increase the fighter's Blade value or Bow value by 1 (to a maximum of 2+).", stats: ['blade', 'bow'], rules: false },
		{
			roll: '6',
			name: 'Fated',
			text: 'Pick a skill for the fighter, a spell from a lore it knows as a signature spell if it is a Wizard or Priest, or 1 of the other results.',
			stats: ['initiative', 'willpower', 'move', 'life', 'blade', 'bow'],
			rules: true
		}
	]
};

/** Blade and Bow are roll targets: better is a lower figure, and 2+ the best. */
const TARGETS = ['blade', 'bow'];
const BEST = 2;

/** Who never earns experience, so never gains a level: Beasts (p. 175), and any fighter with Hollow Existence (pp. 119, 160). */
export const NEVER_EARN = { keywords: ['beast'], rules: ['hollow-existence'] };

interface Deps {
	/** The game's characteristics, read when a level is offered. */
	stats: () => StatDef[];
	/** The skill tables of the fighter's faction, the Veteran Skills first. */
	skills: (faction: Faction) => SkillTable[];
	/** The weapon traits of a piece of the faction's wargear, by trait id: `flame`, `poison`. */
	traits: (faction: Faction, wargear: string) => string[];
}

export function blackDeathCityAdvancement({ stats, skills, traits }: Deps): Advancement {
	const spentLevels = (instance: FighterInstance) => new Set((instance.advances ?? []).filter((a) => a.level > 0).map((a) => a.level));

	function open(instance: FighterInstance, fighter: Fighter): OpenLevel[] {
		const ruleIds = fighter.rules.flatMap((r) => (r.id ? [r.id] : []));
		if (neverEarns({ excluded: NEVER_EARN.keywords, excludedBy: NEVER_EARN.rules }, fighter.keywords, ruleIds) || instance.fromRank === undefined) return [];
		const now = rankOf(instance.tally?.experience ?? 0);
		const spent = spentLevels(instance);
		const levels: OpenLevel[] = [];
		for (let rank = instance.fromRank + 1; rank <= now; rank++) {
			if (!spent.has(rank)) levels.push({ level: rank, note: `Rank ${rank}: roll a dice on the Advancement table and tap the result, then pick what it gives.` });
		}
		return levels;
	}

	/** What the advances add to a characteristic, before the one at `before`. */
	const raised = (instance: FighterInstance, stat: string, before = Infinity) =>
		(instance.advances ?? []).slice(0, before).reduce((sum, a) => sum + (a.stat === stat ? (a.bonus ?? 0) : 0), 0);

	const figure = (fighter: Fighter, instance: FighterInstance, stat: string, before?: number) => {
		const base = fighter.profile[stat];
		return typeof base === 'number' ? base + raised(instance, stat, before) : null;
	};

	const written = (stat: string, value: number) => {
		const format = stats().find((s) => s.key === stat)?.format;
		return format === 'target' ? `${value}+` : format === 'inches' ? `${value}"` : String(value);
	};

	/** The rules the fighter holds already, picked when recruited or taken with an advance. */
	const held = (instance: FighterInstance) => new Set([...(instance.picks ?? []), ...(instance.advances ?? []).flatMap((a) => (a.rule ? [a.rule] : []))]);

	/** The skill tables the fighter may pick from: the Veteran Skills, and its faction's own where it has their keywords and, for some, is a Leader or Champion. */
	function tablesFor(fighter: Fighter, faction: Faction): SkillTable[] {
		const leads = fighter.keywords.includes('leader') || fighter.keywords.includes('champion');
		return skills(faction).filter((t) => (!t.leaders || leads) && (t.keywords ?? []).every((k) => fighter.keywords.includes(k)));
	}

	/** The spells of the lores a Wizard or Priest knows, from the choices it picks its signature spells under. */
	const spellsFor = (fighter: Fighter) =>
		fighter.keywords.some((k) => k === 'wizard' || k === 'priest') ? (fighter.choices ?? []).filter((c) => c.noun?.one === 'signature spell') : [];

	function offer(instance: FighterInstance, fighter: Fighter, faction: Faction): LevelOffer {
		const has = held(instance);
		const only = (keywords?: string[]) =>
			keywords && !keywords.some((k) => fighter.keywords.includes(k)) ? `Needs ${keywords.map((k) => k[0].toUpperCase() + k.slice(1)).join(' or ')}` : null;
		const rule = (id: string, name: string, text: string, type?: string, keywords?: string[]): LevelRule => ({
			id,
			name,
			text,
			...(type ? { type } : {}),
			blocked: has.has(id) ? 'Already has it' : only(keywords),
			weapons: null
		});
		return {
			stats: ['initiative', 'willpower', 'move', 'life', 'blade', 'bow'].map((stat) => {
				const label = stats().find((s) => s.key === stat)?.label ?? stat;
				const now = figure(fighter, instance, stat);
				const target = TARGETS.includes(stat);
				const bonus = target ? -1 : 1;
				if (now === null) return { stat, label, from: '–', to: '–', bonus, blocked: `No ${label} value` };
				const blocked = target && now <= BEST ? `Already ${BEST}+` : null;
				return { stat, label, from: written(stat, now), to: written(stat, now + bonus), bonus, blocked };
			}),
			rules: [
				...tablesFor(fighter, faction).map((t) => ({ heading: t.name, options: t.skills.map((s) => rule(s.id, s.name, s.text, undefined, s.only)) })),
				...spellsFor(fighter).map((c) => ({ heading: 'Signature spells', options: c.options.map((o) => rule(o.id, o.name, o.text, o.type)) }))
			],
			rulesLabel: 'Skills and spells',
			rulesNote: null,
			roll: ROLL
		};
	}

	/** What a rule taken with an advance is, from the fighter's tables and lores. */
	function ruleOf(fighter: Fighter, faction: Faction, id: string) {
		for (const t of skills(faction)) {
			const skill = t.skills.find((s) => s.id === id);
			if (skill) return { name: skill.name, text: skill.text };
		}
		for (const c of fighter.choices ?? []) {
			const option = c.options.find((o) => o.id === id);
			if (option) return { name: option.name, text: option.text ?? '', ...(option.type ? { type: option.type } : {}) };
		}
		return null;
	}

	/**
	 * The skills and spells the advances took, and the weapon figures that a
	 * skill the fighter has changes – one picked on recruitment or given with
	 * its type as well as one an advance took. The characteristics the advances
	 * raised the card counts from the advances itself.
	 */
	function effects(instance: FighterInstance, fighter: Fighter, faction: Faction): AdvanceEffects {
		const rules = (instance.advances ?? []).flatMap((a) => (a.rule ? (ruleOf(fighter, faction, a.rule) ?? []) : []));
		return { rules, keywords: [], stats: [], weapons: weaponsOf(instance, fighter, faction) };
	}

	/** The weapon figures the fighter's skills change, each carried weapon once, by the skill's name. */
	function weaponsOf(instance: FighterInstance, fighter: Fighter, faction: Faction): AdvanceEffects['weapons'] {
		const ids = new Set([
			...(instance.picks ?? []),
			...(fighter.choices ?? []).flatMap((c) => c.given ?? []),
			...(instance.advances ?? []).flatMap((a) => (a.rule ? [a.rule] : []))
		]);
		const held = skills(faction)
			.flatMap((t) => t.skills)
			.filter((s, i, all) => s.weapons && ids.has(s.id) && all.findIndex((o) => o.id === s.id) === i);
		if (!held.length) return [];
		const carried = [...new Set([...fighter.gear, ...instance.wargear])].flatMap((id) => faction.wargear.find((w) => w.id === id) ?? []);
		return held.flatMap(({ name, weapons: skill }) =>
			carried.flatMap((piece) => {
				const { kind, wargear, trait, except, stat } = skill!;
				const has = traits(faction, piece.id);
				if ((kind && piece.kind !== kind) || (wargear && piece.id !== wargear) || (trait && !has.includes(trait)) || (except && has.includes(except))) return [];
				const value = piece.profile?.[stat] && improved(piece.profile[stat], skill!);
				return value ? [{ wargear: piece.id, stat, value, source: name }] : [];
			})
		);
	}

	function describe(instance: FighterInstance, fighter: Fighter, faction: Faction, index: number, _warband: Warband): string {
		const a: Advance | undefined = instance.advances?.[index];
		if (!a) return '';
		if (a.stat) {
			const before = figure(fighter, instance, a.stat, index);
			const label = stats().find((s) => s.key === a.stat)?.label ?? a.stat;
			return before === null ? label : `${label} ${written(a.stat, before)} → ${written(a.stat, before + (a.bonus ?? 0))}`;
		}
		if (a.rule) return ruleOf(fighter, faction, a.rule)?.name ?? a.rule;
		return 'used up';
	}

	return {
		label: 'Rank',
		spend: 'Advancement rolls',
		counter: 'experience',
		floor: (level) => ranks.ranks[level - 1] ?? 0,
		open,
		offer,
		keywords: (_instance, keywords) => keywords,
		effects,
		describe
	};
}
