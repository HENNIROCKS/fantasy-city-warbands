# Fantasy City Warbands (Early)

Build a warband for a skirmish game set in a fantasy city, play its battles
from a deck of cards and carry it through a campaign. Three games so far:
[Black Death City](https://www.blackdeathcity.com/), [Necropolis](https://drive.google.com/file/d/1o60MheZKHSKCFAGHkzloo93Uj7TRvGff/)
and [Wyrdcry](https://wyrdcry.net).

<https://hennirocks.github.io/fantasy-city-warbands/>

Unofficial fan project. No connection to Sam Pearson and Black Death City,
Games Workshop, Peter Vigors and Necropolis, or Johan Markström and the
Wyrdcry project.

**Status: early.** In Black Death City the app builds a warband and runs its
battles and its campaign, from the aftermath to the downtime. In Necropolis it
builds a gathering and counts who is fielded against the Deployment Limit; the
rest of its battle and its campaign are still to come. In Wyrdcry it builds a
warband and runs its battles and its campaign as the Campaign Book has it.

## What it does

- **Build a warband** in five steps: game, faction, the choice the whole
  warband makes, fighters, finish. Whatever would break the budget or a limit
  is disabled and says why – see [Building a warband](docs/building.md)
- **Play a battle on the cards**, with the screen kept on: damage, states,
  rounds, the scenario and its points – see the battle in
  [Black Death City](docs/black-death-city/battle.md),
  [Necropolis](docs/necropolis/battle.md) and [Wyrdcry](docs/wyrdcry/battle.md)
- **End a battle in a few pages**: the aftermath asks for the result, injuries,
  experience or renown, loot and income, and writes them into the warband – see
  [Black Death City](docs/black-death-city/aftermath.md) and
  [Wyrdcry](docs/wyrdcry/aftermath.md)
- **Between battles**, recruit and buy in the builder, or turn a card over to
  write on it, add a photo or move equipment to the stash – see
  [Black Death City](docs/black-death-city/between-battles.md) and
  [Wyrdcry](docs/wyrdcry/between-battles.md)
- **Hire a Wyrdcry hired sword** for one battle, from the ten official ones and
  six homebrew – see [Hired swords](docs/wyrdcry/hired-swords.md)
- **Keep a copy**: export a warband as a file, show it to an opponent through a
  QR code, print its roster as a PDF, or bring it over from the Warband Deck or
  the Warband Builder – see [Files and the roster](docs/files-and-roster.md) and
  [From the Warband Deck or the Builder](docs/wyrdcry/from-the-deck.md)
- **On the home screen**, so Safari keeps your warbands – see
  [Files and the roster](docs/files-and-roster.md)
- **Settings** under the gear: dark and light mode, the scream, the screen kept
  on in a battle, the guides, the games and answers to the first questions – see
  [Buttons and icons](docs/buttons-and-icons.md)

## Games and their rules

| Game | Rules the data follows |
| --- | --- |
| Black Death City | Playtest v1.21 |
| Necropolis | Rulebook v0.9 |
| Wyrdcry | 1.0 – Rulebook 1.0.1, Campaign Book 1.0 and the factions at wyrdcry.net, its playtest factions included |

## Using it at the table

Short guides in plain words, one game night after the other, first by game,
then by topic. The app shows them under the gear, offline too; the files are
in [`docs/`](docs/README.md).

## Roadmap

What is built and what comes next is a checklist in [`ROADMAP.md`](ROADMAP.md),
with ideas nothing is promised for at its end. What changed for players, day
by day, is in [`docs/whats-new.md`](docs/whats-new.md), which the app shows as
What’s new.

## Data

Every warband lives in the browser's IndexedDB, on this one device: no account,
no server, no sync. Export a warband to keep a copy. Add the app to the home
screen, since Safari can remove the data of a site not opened for seven days;
the page under the gear says how. Once opened with a network, the app starts
without one. Photos of the painted models stay on the device and never go into
an export.

## Development

Node 20 or newer. Go through the `Makefile` rather than calling npm directly –
it puts Homebrew's Node first in the `PATH`, where an older one would otherwise
win and fail with a message that reads like a problem with the project.
How to contribute and how the code is laid out:
[`CONTRIBUTING.md`](CONTRIBUTING.md).

```sh
make install
make dev
```

| Command | Purpose |
| --- | --- |
| `make install` | install the dependencies |
| `make dev` | development server on the local network; opens `/dev`, a QR code to open it on a phone |
| `make build` | static site into `build/` |
| `make check` | type check |

## Deployment

GitHub Actions builds the app on every push to `main`, runs the type check
first and publishes it to GitHub Pages.

## Where the rules come from

- **Black Death City** – transcribed by hand from the Black Death City
  Playtest v1.21 by Sam Pearson. Where the playtest contradicts itself, the
  fighter's own scroll wins over the fighter list.
- **Necropolis** – transcribed by hand from the Necropolis Rulebook v0.9 by
  Peter Vigors, a draft with placeholders and examples that do not add up
  yet; its gaps are listed in DEVIATIONS.md.
- **Wyrdcry** – kept by hand in the shape of the
  [Wyrdcry Warband Deck](https://github.com/HENNIROCKS/wyrdcry-warband-deck)'s
  ruleset, and following Wyrdcry 1.0: the Rulebook 1.0.1, the Campaign
  Book 1.0 and the factions at [wyrdcry.net](https://wyrdcry.net). Wyrdcry is by
  Johan Markström; the rules belong to the Wyrdcry project.
- **Homebrew** – fan-made factions and hired swords, transcribed from their
  authors' documents, which the app links where it shows them. Made by fans:
  questions about their rules go to their authors, not to the app. A homebrew
  warband of your own can be
  [submitted](https://github.com/HENNIROCKS/fantasy-city-warbands/issues/new?template=homebrew.yml).

Where the app reads a game differently from its page or its data, or settles a
contradiction one way, [`DEVIATIONS.md`](DEVIATIONS.md) says so.

A wrong number or rules text is worth a
[report](https://github.com/HENNIROCKS/fantasy-city-warbands/issues/new?template=rules.yml).

## Licence

The code is MIT, see [LICENSE](LICENSE). The rules data under `src/lib/rules/`
is not covered by it: it belongs to the authors of the games. The Wilhelm
scream (`src/lib/assets/sounds/`) is converted from
[Wilhelm_Scream.ogg](https://commons.wikimedia.org/wiki/File:Wilhelm_Scream.ogg)
on Wikimedia Commons, released there under CC0. The start screen's etching
(`static/start-screen-v2.webp`), faint behind every page as well, is cropped from
[an etching after Urs Graf, 1524](https://wellcomecollection.org/works/nuac38hn)
in the Wellcome Collection, marked there as public domain. The game logos in
`static/` belong to their games, as the rules data does, and are used with
their permission.
