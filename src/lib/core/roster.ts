/**
 * The warband as a printed roster: the warband, one row per fighter, then every
 * rule the warband carries once, with the fighters that carry it. Laid out as
 * the Wyrdcry Warband Deck's roster.
 *
 * It reads the cards rather than the warband. Every figure on the roster is one
 * a card already shows, so the two cannot come apart.
 */

import { companyOf, fighterCard, warbandCard, type CardEntry, type FighterCardData, type WarbandCardData } from './card';
import type { Faction, GameSystem, Warband } from './types';

export interface RosterFighter {
	name: string;
	type: string;
	/** In the order of the game's stats, spelled as the card spells them. */
	stats: string[];
	cost: string;
	/** Experience, then the game's own counters, as the card has them. */
	campaign: string[];
	keywords: string;
	/** The fighter's own rules and those an item gives, labelled as on the card: `[Triple] Murder-Stab`. */
	abilities: string[];
	/** Each with its values in the order of the game's weapon columns, and its rules' names: `Reload, Two-handed`. */
	weapons: { name: string; values: string[]; traits: string }[];
	/** Armour and items – no profile, so they share one line. */
	items: string;
	/** Why the fighter sits out, if it does, then the player's own notes from the back of the card. */
	notes: string[];
	/** How many of the game's `marks` are filled in, from the counter they show. */
	marked: number;
}

export interface RosterRule {
	name: string;
	/** `Faction rule`, `Ability`, `Weapon rule`, `Item`, a rule type such as `Triple`, or a choice such as `Origin`. */
	type: string;
	/** `Everyone` where every fighter carries it. */
	fighters: string;
	/** What the rules table sets before the text, as the card labels it: `[Triple]`, `(Origin)`, `(Weapon Rule: Sword)`. Empty for an ability without a type. */
	tag: string;
	text: string;
	/** The app speaking, such as `Already included.` */
	note?: string;
}

export interface Roster {
	title: string;
	name: string;
	/** `Wyrdcry • Clan Eshin`. */
	subtitle: string;
	/** The warband card's figures, each a heading and its value, and the battles won, drawn and lost where the game keeps a campaign. */
	figures: { label: string; value: string }[];
	/** The warband card's stash, the gold left first; empty where there is neither. */
	stash: string;
	statLabels: string[];
	weaponLabels: string[];
	/** The headings over the fighters' campaign counters, none where the game keeps no campaign. */
	campaignLabels: string[];
	/** Whether the weapons' traits take a column of their own, as the game's `roster.traits` says. */
	traits: boolean;
	/** The game's column of circles to tick by hand, such as Black Rot. */
	marks?: { label: string; count: number; key?: string };
	/** The lines to fill in by hand, as the game's `roster.blanks`. */
	blanks: { label: string; slots?: string[]; withStash?: boolean }[];
	/** What the warband picked under its faction's choices, `Origin`, where the game shows it; empty otherwise. */
	picked: { label: string; value: string }[];
	/** The player's notes on the warband, where the game shows its picks; empty otherwise. */
	notes: string;
	/** The heading over the cost column: `gc`, `silver`. */
	currency: string;
	fighters: RosterFighter[];
	rules: RosterRule[];
}

/* Whatever has no place here first – a choice such as Origin – then the
   faction's rules, the fighters' own by type, and what the gear brings. */
const RULE_ORDER = ['Faction rule', 'Ability', 'Trait', 'Double', 'Triple', 'Quad', 'Reaction', 'Weapon rule', 'Item'];

/** The tag of a rule whose label names no type, by the place it comes from. */
const FALLBACK_TAG: Record<string, string> = {
	'Faction rule': '(Faction Rule)',
	'Weapon rule': '(Weapon Rule)',
	Item: '(Item)'
};

function entries(card: FighterCardData, kind: string): CardEntry[] {
	return card.sections.filter((s) => s.kind === kind).flatMap((s) => s.entries);
}

/** `split` is the place among the weapon values of the one whose `a/b` fills two columns, -1 for none. */
function toFighter(card: FighterCardData, split: number, counters: string[], marks?: string): RosterFighter {
	return {
		name: card.name,
		type: card.subtitle,
		stats: card.stats.map((s) => s.value),
		cost: card.campaign.find((v) => v.key === 'cost')?.value ?? '',
		/* One value per counter column, empty where the card leaves the counter out, so the cost stays under its own heading. */
		campaign: counters.map((key) => card.campaign.find((v) => v.key === key)?.value ?? ''),
		marked: Number(card.campaign.find((v) => v.key === marks)?.value ?? 0),
		keywords: card.keywords.join(', '),
		abilities: entries(card, 'fighter').map((e) => e.label),
		weapons: card.weapons.map((w) => ({
			name: w.name,
			values: split < 0 ? w.values : w.values.flatMap((v, i) => (i === split ? splitValue(v) : [v])),
			/* A line that only says a figure counts a talent or a skill in is no trait of the weapon. */
			traits: (w.explanation?.rules ?? []).filter((r) => !r.counted).map((r) => r.label).join(', ')
		})),
		items: card.items.map((i) => (i.count > 1 ? `${i.name} ×${i.count}` : i.name)).join(', '),
		/* Why the fighter sits out, as the band across its card says it, ahead of the player's own notes. */
		notes: [...(card.away ? [card.away] : []), ...entries(card, 'notes').map((e) => e.text)]
	};
}

/** `1/d6` as two columns; a value without the slash keeps the second empty, a dash. */
function splitValue(value: string): [string, string] {
	const at = value.indexOf('/');
	return at < 0 ? [value, '–'] : [value.slice(0, at), value.slice(at + 1)];
}

/**
 * Every rule once, with the fighters it applies to; two of one name that read
 * differently stand apart. A label in brackets names its type, `[Triple] Murder-Stab`;
 * one in parentheses the choice it was picked under, `(Origin) The Hunt
 * Descends`. One without either takes the type of the place it comes from.
 */
function collectRules(cards: FighterCardData[]): RosterRule[] {
	const rules = new Map<string, Omit<RosterRule, 'fighters'> & { carriers: string[]; weapons: string[] }>();

	const add = (entry: CardEntry, fallback: string, carrier: string, weapon?: string) => {
		const match = entry.label.match(/^([[(])([^\])]+)[\])]\s*(.*)$/);
		const type = match ? match[2] : fallback;
		const name = match ? match[3] : entry.label;
		const tag = match ? (match[1] === '[' ? `[${type}]` : `(${type})`) : (FALLBACK_TAG[fallback] ?? '');
		/* The text too: two rules of one name may read differently, as Black Death City's Spellcraft by its lore. */
		const key = `${type}|${name}|${entry.text}`;
		const rule = rules.get(key) ?? { name, type, tag, text: entry.text, note: entry.note, carriers: [], weapons: [] };
		/* A faction pick that raises some fighters only, Huntsmen the Marksmen, is in their figures on the sheet. */
		if (fallback === 'Faction rule' && !rule.note && entry.note) rule.note = entry.note;
		if (!rule.carriers.includes(carrier)) rule.carriers.push(carrier);
		if (weapon && !rule.weapons.includes(weapon)) rule.weapons.push(weapon);
		rules.set(key, rule);
	};

	/* A fighter a faction rule leaves out is no carrier of it, and its hint is no text for the list. */
	for (const card of cards) {
		for (const e of entries(card, 'faction')) if (!e.leftOut) add(e, 'Faction rule', card.instanceId);
		for (const e of entries(card, 'fighter')) add(e, 'Ability', card.instanceId);
		for (const weapon of card.weapons) {
			/* The row's name carries the count, `Sword ×2`; the rule belongs to the sword. */
			const name = weapon.name.replace(/ ×\d+$/, '');
			for (const e of weapon.explanation?.rules ?? []) if (!e.counted) add(e, 'Weapon rule', card.instanceId, name);
		}
		for (const item of card.items) if (item.text) add({ label: item.name, text: item.text }, 'Item', card.instanceId);
	}

	/* The card's `Unnamed fighter` would not tell two fighters apart in a list. */
	const names = new Map(cards.map((c) => [c.instanceId, c.unnamed ? `Unnamed ${c.subtitle}` : c.name]));

	return [...rules.values()]
		.sort((a, b) => RULE_ORDER.indexOf(a.type) - RULE_ORDER.indexOf(b.type) || a.name.localeCompare(b.name))
		.map(({ carriers, weapons, ...rule }) => ({
			...rule,
			fighters: carriers.length === cards.length ? 'Everyone' : carriers.map((id) => names.get(id)).join(', '),
			tag: weapons.length ? `(Weapon Rule: ${weapons.sort((a, b) => a.localeCompare(b)).join(', ')})` : rule.tag
		}));
}

export function toRoster(warband: Warband, faction: Faction, game: GameSystem): Roster {
	const card: WarbandCardData = warbandCard(warband, faction, game);
	const fighters = warband.fighters.map((f) => fighterCard(f, faction, game, warband.picks, [], [], {}, companyOf(warband)));
	const split = game.roster.split ? game.weaponStats.findIndex((s) => s.key === game.roster.split) : -1;
	const counters = game.campaign?.fighter.filter((c) => c.key !== game.roster.marks?.key).map((c) => c.key) ?? [];

	return {
		title: game.roster.title,
		/* The faction's name stands in, as the file is named after it too. */
		name: card.unnamed ? faction.name : card.name,
		/* The sheet has one line under the name, so the origin joins it. */
		subtitle: card.originLabel ? `${card.subtitle} • ${card.originLabel}` : card.subtitle,
		figures: [
			...card.tables
				.flat()
				.filter((v) => !v.target)
				.map((v) => ({ label: v.label, value: v.value })),
			...(game.roster.figures
				? game.roster.figures.map((f) => ({ label: f.label, value: f.value(warband) }))
				: game.campaign
					? [{ label: 'Won / Drawn / Lost', value: card.results.join(' / ') }]
					: [])
		],
		stash: card.stash,
		statLabels: game.roster.stats,
		weaponLabels: game.roster.weapons,
		/* One heading per counter the card carries; where the game names no short
		   ones, the card's own labels stand in. */
		campaignLabels: game.campaign ? (game.roster.campaign ?? game.campaign.fighter.filter((c) => c.key !== game.roster.marks?.key).map((c) => c.label)) : [],
		currency: game.currency,
		traits: game.roster.traits ?? false,
		...(game.roster.marks ? { marks: game.roster.marks } : {}),
		blanks: game.roster.blanks ?? [],
		picked: game.roster.choices
			? faction.choices.map((c) => ({ label: c.name, value: c.options.filter((o) => warband.picks[c.id]?.includes(o.id)).map((o) => o.name).join(', ') }))
			: [],
		notes: game.roster.choices ? (warband.notes?.trim() ?? '') : '',
		fighters: fighters.map((f) => toFighter(f, split, counters, game.roster.marks?.key)),
		rules: collectRules(fighters)
	};
}
