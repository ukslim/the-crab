# Video concept notes

Creative decisions from conversation with the writer. Constraints in CLAUDE.md still apply (joyful, slightly baffled, no explaining the source, only "Clawdia" is named).

## Setting

The whole video takes place at a music festival. Paper-puppet look throughout.

## Day to night arc

The video moves from daytime to nighttime over the song.

- **Start (day):** lots of greenery, a festival stage, festival site details (tents, flags, stalls), lots of dancing, especially in the choruses.
- **End (night):** a night scene with lots of crabs, disco lights and lasers.
- The shift should be gradual, driven by song progress, not a hard cut. Suggested: sky, grass and palette lerp from day to dusk to night across the verses and choruses, with stage lights and lasers fading in as the light drops. This should be a single parameter (e.g. `dayness` 1 to 0) derived from the moment, so it can be tuned in one place.
- The "CRAB TEAM!" crowd response grows from one or two voices in Chorus 1 to a full crowd by Chorus 3 (from CLAUDE.md). In the video, more characters and crabs join the dancing as it grows.
- Later sections (Chorus 4 and 5, Outro) are where the night, crabs, lasers and disco lights peak. Chorus 4 is deadpan and sparse, so hold the lights back there and let Chorus 5 (full band) open everything up.

## Cast

Start with **5 distinct characters**, then duplicate them (palette swaps, small prop or position variations, seeded jitter) to fill the crowd. This saves effort now and leaves room to add new characters in a later iteration. Design the character code so adding a new character type is one entry in a list, not new draw logic.

### Lead singer (fixed, never duplicated)

- Looks like the voice sounds: a woman of about 25.
- Happy, joyful. Dressed as a festival-goer: wellies and a summer dress.
- Arms waving around.
- Crude mouth animation (a few mouth shapes, stepped with the paper-stop-motion frame rate, driven by the beat or the lyric line being sung).
- Must stay visually consistent throughout, including at night (same outfit and proportions, only lit differently).

### Crowd (4 more characters, to be decided)

The other four are not yet specified. Candidates to settle in the next pass: a steward in hi-vis (the lyrics mention one), someone holding a pint, a phone-holder, and someone in a ridiculous festival costume. Check against the lyrics before fixing these, since the lyric imagery is the source for props.

## Decisions made in the first full cut

- **Crowd (second pass):** most of the crowd now comes from a mix-and-match character creator (hair, hats, tops, legs, shoes, faces, accessories, props), with the five original types kept as story presets. Glow-stick headbands glow at night.
- **Crowd (first pass):** five archetypes: bucket hat with a pint, glitter and sunglasses (sometimes a phone), beard and beanie (sometimes a flag), the Crab Team (claw headband, red tee), and the steward (hi-vis).
- **Crab Team:** only two members shout in Chorus 1. About a quarter of the crowd joins in Chorus 2, and everyone by Chorus 3. Some of the people who join put on claw headbands.
- **Crabs:**
  - Verse 1: one small papier-mâché crab (Clawdia) rises out of the crowd on two poles. She grows a little each chorus.
  - Chorus 2: she is repainted pink for "or so they say".
  - Chorus 3: she shoots up to twice her size for "fourteen metres tall".
  - Chorus 4, last line: an enormous crab rises behind the stage and dominates it for the rest of the song.
  - Crabs on sticks appear in the crowd from Chorus 2, a few at first and lots from Chorus 5 through the sing-along.
- **Day to night:** full day through Chorus 1, golden by Chorus 2, dusk by Chorus 3, night from the bridge. Lasers and stage lights peak in Chorus 5. Chorus 4 starts deadpan, with a still crowd and dim lights.
- **Lyric images used:** the colour card held up beside Clawdia, the drones scanning her and showing a blank display on "nothing" and a tick on "assessed", the peacock screaming on a fence post, the phones held up, the photos flying off and shrinking, and a hand-painted banner reading '23 for "It says so". The bridge has the steward, Clawdia's claws for "no weapons", and two friends standing still with pints. The banner is the only text in the video.

## Open questions

- Who the other four characters are (see above).
- Whether the crabs appear only at night or are glimpsed earlier in the day (for example in the chorus). The brief wants "lots of crabs" by the end.
- Whether the lead singer stays on the stage throughout or moves through the crowd.
- The writer's message was cut off at "Do you want", so there may be a further point to pick up.
