# Roadmap

<!-- One line per item, a short clause of detail is fine. No sub-items, no
     rationale, no dates. Ticked items stand above the open ones, never among
     them. The ticked block opens with an overview, one line per area; below
     it a finished item gets a line of its own at the end of the block, so the
     newest stand last. Once there are more than about ten of them, they are
     folded into the overview lines.
     The emoji marks the kind of work: 🛠️ building and changing a warband,
     📚 a game's rules and data, 🃏 the cards, 📄 print and export, ⚔️ during
     a battle, 📈 the campaign, 🎨 design and interface, ⚙️ under the hood. -->

- [x] 🛠️ Build a warband in five steps – game, faction, the warband's choice, fighters, finish – with budget, limits and what a fighter may carry checked, and whatever would break them disabled with the reason
- [x] 🛠️ Keep a warband up to date: come back to any step, duplicate or remove a fighter, star a favourite, filter the list by game and faction, one menu per warband with Show to opponent, delete after a question, recruit and dismiss between battles
- [x] 📚 Wyrdcry 1.0: the Rulebook 1.0.1, the Campaign Book and the six official factions with the site data of November, with the author's answers; the playtest factions from wyrdcry.net under their own heading; where the app reads the rules its own way, in DEVIATIONS.md
- [x] 📚 Wyrdcry homebrew: Clan Moulder, Clan Pestilens, the Dwarf Treasure Hunters, the Greenskin Marauders, the Imperial Gunnery School, the Imperial Ogres, Kislev, the Norse Wanderers, the Shadow Warriors and six hired swords, with a form to submit a warband
- [x] 📚 Black Death City Playtest v1.21: the four factions and the Nachtwraiths with their wargear, Origins and carrying limits, starting experience and the warband rating, special rules, both skill tables of each faction and signature spells, the Misbegotten's mutations, nine scenarios on the 2d6 table with their twists; older saved warbands carried over
- [x] 📚 Necropolis Rulebook v0.9: the five Covenants and the Wretched Undead with their leaders, minions, armaments, elements, mana, spells and traits, and the Deployment Limit on the card
- [x] 🃏 Fighters as cards in the Warband Deck's design: a warband card, a colour per warband, photos or else initials, fluff and notes on the back, derived values explained when tapped, a weapon figure that a rule, a level or a skill changes too; Black Death City's armour, shields and Heavy Plating counted into the figures, a Polearm beside a Held Item Unwieldy
- [x] ⚔️ Track a battle on the cards, with the screen kept on: damage, states, rounds with undo, the enemies each fighter takes out, the result into the battle history or Cancel battle; Wyrdcry's morale, poison, wounds, the fifth round and single-use items; Black Death City's bloodied fighters, flee test, prepared spells, underdog, scenario, twist, both warbands' points, treasure and battle groups with reinforcements; Necropolis' fielded models within the Deployment Limit, Victory Conditions, Environments and Dread Omens
- [x] 📈 Wyrdcry's campaign: the aftermath with renown, favour, income and the battle history, injuries, renown spent on characteristics and heroic talents, the Blood of Von Carstein, a new leader, Underdogs, the loot tables, magic items and Explore District
- [x] 📈 Wyrdcry between battles: the stash, the Trading Post with its rarity roll, hired swords for one battle, corrections by hand
- [x] 📈 Black Death City's campaign: the aftermath with injuries, Black Rot, a champion assuming command, experience and ranks, advancement rolls, the underdog's bonuses, holdings and the stronghold, Explore the City, curiosities and relics, income, leeching, recuperating and retiring a fighter
- [x] 📄 Files: export and import as JSON, from the Warband Deck and the Warband Builder too with its talents, the roster as a PDF with Black Death City's sheet's fields, a read-only link as a QR code for the opponent
- [x] 🎨 The interface: light and dark mode in the Card Creator's design, the app icon, an about page, guides under the gear, the update bar, a ring per game for how much of it the app carries, a start screen after Urs Graf and the tuck box, Homebrew on the warband card
- [x] ⚙️ Under the hood: deploy to GitHub Pages, storage in IndexedDB, offline once opened, a new version offered as soon as it is deployed
- [x] 📈 Black Death City: the relic of a vault in Rumours of Relics into the stash in the aftermath
- [x] 📈 Black Death City: the stronghold upgrades’ tallies on the warband card and in the downtime, Skeleton Guards and Wardens, the Armourers’ armour for henchmen
- [ ] 📄 The roster per game, as each game's own sheet has it
- [ ] 📈 Necropolis' campaign

## Ideas

Nothing promised, nothing planned.

- 🃏 NFC tags under the model bases, so holding the phone to a model opens its card
- 🃏 Faction rules on the warband card as well, not only on every fighter card
- ⚙️ A desktop mode that really saves, over the File System Access API
- 🎨 Filter the list by a group of its own, such as a campaign, rather than by the deck's colour
- 📄 Photos in the JSON export beside the warband, their crop kept, the file's version unchanged
- 🛠️ Ready-to-go warbands for each game, to start playing at once and tweak later
- 📈 Black Death City: the strongholds’ own tallies, as the Chapter House’s Holy Relics and the Blasphemous Study’s scrolls
- 📈 Black Death City: an upgrade that raises a fighter’s limit, as the Prayer Room’s 0–2 Guild Clerics
- 📈 Black Death City: count the Curiosities a Disenchantment Hall sells when the stash sells them
- 📈 Black Death City: a line in the aftermath for what goes into the stash, the search party's finds and the scenario's spoils
- 🃏 Black Death City: a skill that gives or takes a weapon trait, as Unholy Strength and Great Weapon Master, on the weapon
