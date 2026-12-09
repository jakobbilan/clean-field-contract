# The Clean Field Contract

A policy brief, published as a single web page, on paying Punjab’s farmers for paddy fields left unburnt.
By Elchin Abbasov, Jakob Bilan, Timeo Goncalves, Narmin Isgandarli, Jack King, Ann Mary Philip and Cosimo Zatti
(School of Public Policy, LSE).

Plain HTML, CSS and JavaScript served by GitHub Pages. A small Python pipeline refreshes the satellite fire
data every day during the burning season and fetches the satellite images, the photograph and the wind data.

## Publish it

1. Create a new public repository on GitHub, for example `clean-field-contract`, with no README.
2. Upload the contents of this folder to the repository root, so that `index.html` sits at the top level.
   Include the hidden `.github` folder (it holds the workflow) and the `.nojekyll` file. On a Mac, press
   Cmd+Shift+. in Finder to show hidden files before selecting everything.
3. Settings, Pages, Build and deployment, Source: choose **GitHub Actions**. The upload in step 2 starts the
   workflow "Build and publish", which deploys the page to `https://<user>.github.io/clean-field-contract/`.
4. Request a free map key from NASA FIRMS (https://firms.modaps.eosdis.nasa.gov/api/map_key/; an e-mail address
   is enough) and add it under Settings, Secrets and variables, Actions, as a repository secret named `FIRMS_MAP_KEY`.
5. Actions, Build and publish, Run workflow. This run downloads three NASA satellite images, the photograph, ten
   seasons of hourly wind and three seasons of fire detections, commits them and redeploys the page. After that
   the workflow runs every day from September to December.

Before step 5 the page shows its vector map, schematic wind lines and the official figures. If the data
step fails, the deploy step still publishes the page as it is; the log under Actions shows which source failed.
GitHub pauses scheduled workflows in public repositories after 60 days without activity. Every run writes
`data/status.json`, so a monthly run keeps the repository active: add the line `    - cron: "0 6 1 * *"` under
`schedule:` in `.github/workflows/site.yml`.

## Sentinel-2 burn scars

The page maps, for every season since 2020, where Punjab's land shows a burn scar on Sentinel-2 images and in which
week it first appeared: the way the contract would check fields, rather than the fire count. It is an experimental
estimate (weekly median composites; burnt from the first week with BAIS2 > 0.90 and NBR < 0.20, after Naeher and Ziulu
2025), sampled every 0.0025 degrees (about 250 m). Each season becomes one image in `assets/burn/`, from which the
pipeline computes the shares by district and by week (`data/burnt.json`, `data/figures/burnt-land-sentinel2.csv`).
The page uses them in four places: the burn-scar step of the map story, the Sentinel-2 line in Figure 1, the right-hand
chart of "This season, measured two ways" and two sentences generated from the numbers. Until the first run, these
parts stay hidden.

Set up once:

1. Register for free at https://dataspace.copernicus.eu.
2. Open the Sentinel Hub dashboard at https://shapps.dataspace.copernicus.eu/dashboard/, go to User settings and
   create an OAuth client. Copy the client ID and the secret (the secret is shown only once).
3. Add two repository secrets under Settings, Secrets and variables, Actions: `CDSE_CLIENT_ID` and
   `CDSE_CLIENT_SECRET`. The workflow already passes them to the build.

The free tier allows 10,000 processing units a month and 300 a minute. Each season is requested as 16 tiles, paced
below 240 units a minute, and the log prints the units each season used (310 to 420 a season in the runs of 1 December 2026). A run computes at most two seasons: the
running season first, then 2021, 2020 and the rest, so the series fills in over four runs. While a season runs it is
recomputed once a week. If the monthly allowance runs out, the pipeline stops and carries on the next month.

## Media pack

`press/` holds the media materials listed at the bottom of the page: a one-page summary (PDF), six messages as
landscape and portrait images, the brief's figures, four maps, thumbnails, and one ZIP with everything and the data.
They are static files made from the data of 6 December 2026, redrawn that day after the text was aligned with the final presentation of 10 December 2026 (cost-benefit figures, checks, pass mark) and the page, the game and the media files moved to one colour, the red of the fires, with neutral greys; `press/social-card.png` is the preview image that link previews show (set in the page's `og:image` tag). To remake them after the data or the text change, run
on a copy of the repository with its data:

    pip install playwright pillow && python -m playwright install chromium
    python tools/press.py

The sources of the cards and the summary are in `press/source/`. Figure 10 and the one-page summary were added and redrawn on 9 December 2026, with the detection and enforcement section.

## What updates itself

| Part | How often |
| --- | --- |
| Fire detections on the map and the "This season" chart | Daily, 15 September to 20 December (NASA FIRMS) |
| 30 m field image | Each season, once a clear date exists; chosen automatically |
| Sentinel-2 burn scars by season, week and district | Running season weekly, 15 September to 30 November; earlier seasons once, two per run |
| Satellite overview images, wind field | Once; again only with "Download everything again" |
| Official counts, fines and police cases quoted in the text | By hand, from the sources cited |

To look at it locally: `python3 -m http.server 8000`, then open http://localhost:8000.

## What is on the page

| Part | What it does |
| --- | --- |
| Map story | Scrolls from South Asia to Punjab, the six districts that cause about 40% of India’s crop-smoke deaths, and a single field. Fire detections play forward day by day as you scroll. On upright phones the map holds the top of the screen and the text runs below it. |
| Burn scars | A map-story step showing every 250 m sample of Punjab with a burn scar on Sentinel-2 this season, with the season’s fire detections on top |
| Wind | Evenly spaced, moving streamlines of the season-mean wind 50 m above ground (NASA POWER, MERRA-2, 15 October to 30 November 2016–2025), drawn on their own canvas. Until the data are downloaded, the lines show the prevailing north-westerly flow and are labelled as schematic. |
| Imagery | Blue Marble Next Generation for the two overview steps, VIIRS (11 November 2021) for the smoke steps, VIIRS for the Punjab steps with fire dots on top, and a 30 m HLS image of burn scars for the field step. Each scene is larger than any view, so the image always fills the map. |
| Figure 1 | Official fire counts since 2020 against mapped burnt area: our Sentinel-2 series, the Punjab Remote Sensing Centre and iFOREST |
| This season | Fire detections and land with a burn scar, this season against the last |
| Figures 2 to 5 | The timing of burning against satellite passes; the price of clearing a field without fire; what has been tried; the results of the Punjab trial |
| Figure 6 | Calculator: what a farmer with a given number of acres would receive |
| Figure 7 | Who pays for each enrolled acre, in 2027 and from 2028 |
| Figure 8 | Explorer: acres no longer burnt, deaths averted and public money at any assumed effect |
| Figure 9 | From notification to statewide payments, with targets and fallbacks |
| Figure 10 | What happens when a field burns: the alert, the 24-hour check, the flying squads’ re-checks, the fine and red entry, and the way back into the contract |
| Sharing | WhatsApp and e-mail links, copy link, and a print layout that turns the page into a printable brief |
| Game | A separate page, `play/`: the player farms 4 acres for two harvests, under today’s rules and then with the contract, and an account shows what each choice costs. A progress line names each step; on phones the bar at the foot of the screen holds the balance and the next step. The game ends on one screen that sums up both harvests. Smoke spreads over the screen whenever the field burns, and green confetti falls when the contract pays for a clean field; a clean field in 2026 gets no effect, because today nobody pays for it. The field shows a night burn with embers, machine dust, wheat coming up green after sowing and a satellite crossing during the check. All motion is off when the reader asks for less. Linked from the chapter on why farmers burn and from Media materials |

## Verification

`data/claims-register.csv` lists every number and finding on the page with its source, the page or table it
comes from, the type of evidence and when it was checked (26 November to 6 December 2026). Figure 3 and the baler figure are
recomputed from the CEEW survey microdata; the cost figures are taken from the group’s cost-benefit note.
Rows 71 to 89 cover the game: each price, delay, fine and survey share it uses, and the balance of every choice. Rows 90 to 93 (6 December 2026) cover the two-agency checks, the 3-point pass mark and the caveat that tilling hides burn scars. Rows 94 to 98 (6 December 2026) record the cost-benefit figures of the final presentation: the central assumption, the cost of public funds, the Monte Carlo result, officials judged on burnt area and the enrolment targets; rows 47 to 54, 63 and 67 were updated with them. Rows 99 to 117 (9 December 2026) cover detection and enforcement: alerts, field checks, flying squads and drones, fines and their collection, red entries, Haryana’s penalty and the imagery to come.

## Layout

| Path | Contents |
| --- | --- |
| `index.html` | All text, figure slots and the numbered reference list |
| `play/index.html`, `play/play.css`, `play/play.js` | The game. Its numbers are set at the top of `play.js`, each with its source; the list of sources is at the foot of `play/index.html` |
| `play/social-card.png` | The game’s link preview (1200 × 630), made by `tools/game_card.py` |
| `css/site.css` | Type, colour tokens (light and dark), layout, print styles. One colour scale, the red of the fires from a pale tint to a deep red, with neutral greys for everything else |
| `js/site.js` | Map story, data loading, charts, calculator, explorer, sharing |
| `js/data.js` | Every number behind the figures, each with its source key |
| `js/geo.js` | District and state boundaries, coast and rivers (TopoJSON) |
| `js/india.js` | India’s national boundary and state lines (GeoJSON, simplified) |
| `data/figures/` | CSV files behind Figures 1, 3 and 5, and the Sentinel-2 estimate by season and district (written by the pipeline) |
| `data/claims-register.csv` | Source, locator and check date for every claim on the page |
| `data/*.json` | Written by the pipeline: `assets.json`, `windfield.json`, `live.json`, `fires-<season>.json`, `burnt.json` |
| `assets/` | Satellite images and the photograph, downloaded by the pipeline; `assets/burn/` holds one burn-scar image per season |
| `icon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The page icon: a dark red dot |
| `pipeline/` | Python, standard library only, with offline tests |
| `tools/refs.py` | Numbers citations by first appearance and orders the reference list; fails on a missing entry |
| `tools/figures.mjs` | Rewrites the CSV files from `js/data.js` |
| `tools/game_card.py` | Draws the game’s link preview (needs Playwright, like `tools/press.py`) |
| `vendor/`, `fonts/` | D3 7.9.0, topojson-client 3.1.0, STIX Two Text and Fira Sans, with licences |

## Editing

- Text: edit `index.html`. Cite with `<sup class="refs"><a href="#r-key"></a></sup>`, add `<li id="r-key">…</li>`
  to the reference list, then run `python3 tools/refs.py`.
- Numbers: edit `js/data.js`, then run `node tools/figures.mjs`.
- After changing `css/site.css`, `js/data.js` or `js/site.js`, raise the `?v=` date on its tag in `index.html`, so that
  browsers fetch the new file instead of a cached one.
- Sources, places and dates used by the pipeline: `pipeline/config.py`.
- Game: numbers at the top of `play/play.js`, text in the same file, sources at the foot of `play/index.html`.
  After a change, raise the `?v=` number on `play.css` and `play.js` in `play/index.html` so browsers fetch the new files,
  update the claims register (rows 71 to 89, 91 and 92) and, if the farm or the prices change, run `python tools/game_card.py`.

## The pipeline

`python -m pipeline.build` (`--refresh` downloads everything again; `--offline` rebuilds from saved files).

- Fire detections: NASA FIRMS area API, VIIRS on NOAA-20, five days per request; standard-processing data for
  seasons that ended at least 100 days ago, near-real-time data otherwise. Kept: points inside Punjab’s districts,
  15 September to 30 November in India time, nominal or high confidence, no duplicates.
- Wind: NASA POWER regional daily API, U50M and V50M, four tiles of at most 4.5 degrees, 15 October to 30 November
  2016–2025, averaged per grid cell into `data/windfield.json`.
- Field image: NASA GIBS WMS, HLS S30 and L30 true colour; small previews of each date are scored by JPEG size and
  the clearest date (least cloud and missing data, most texture, scored with Pillow) is downloaded at 2048 px
  (`data/field-image.json`). Image file names carry a hash of area, size and layer; images no longer used are removed.
- Satellite images: NASA GIBS WMS, VIIRS on Suomi NPP and MODIS on Terra true colour, 11 November 2021, the day
  NASA’s Earth Observatory showed smoke streaming from Punjab towards Delhi.
- Photograph: Wikimedia Commons, Neil Palmer (CIAT), CC BY-SA 2.0.
- Phone copies: each satellite image and the photograph also gets a copy at most 1280 px wide (`-m.jpg`), which phones load instead.

Checks run before a file is replaced: points inside Punjab’s box, days and times in range, counts that match
the rows, cumulative series that never fall, no refresh that loses more than 10% of a season, and wind shares
that cover at least 80% of the expected hours and sum to one. `python -m pytest -q pipeline/tests` runs offline.
The live services could not be reached from where this was built, so check the first workflow run.

## Caveats

- FIRMS detections are raw detections by one satellite, not Punjab’s official count; the page says so.
- The satellite image is from 2021; fire detections are from the seasons named on the map.
- The boundaries have 22 districts; Malerkotla, created in 2021, is shown within Sangrur.
- Every public source on the page has a link. The group’s design notes and cost model are unpublished course documents.

## Licences

Boundaries: INDIAN-SHAPEFILES by datta07 (MIT). Coast and rivers: Natural Earth (public domain). Fire data:
NASA FIRMS. Wind: NASA POWER. Imagery: NASA GIBS. Photograph: Neil Palmer (CIAT), CC BY-SA 2.0. D3 and
topojson-client: ISC. STIX Two Text and Fira Sans: SIL Open Font Licence 1.1. Text: the authors.
