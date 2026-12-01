# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Goal

Build a browser-based music video for the song "The Crab". Stack: Vite + TypeScript + Canvas 2D, no framework. Art style: clean vector paper-puppet / paper stop-motion look (flat cut-out shapes with drop shadows, visuals stepped at ~8-12 fps with small seeded jitter while the audio stays continuous). No tests or git repo yet.

## Commands

- `npm run dev`: dev server with reload
- `npm run build`: type-check (`tsc`) then `vite build` into `dist/`, the publishable static site (relative URLs via `base: './'`, so it can be hosted from any folder; the host must support HTTP range requests for seeking in the mp3). `npx vite preview` serves it locally.
- `npx tsc`: type-check only
- `node tools/make-shots.ts`: regenerate `public/shots.json` (shot list and scene keyframes)
- `node tools/make-captions.ts`: regenerate `captions/the-crab.en.srt`, the closed captions for the YouTube upload (cue times from the lip-sync vocal model, text from timeline.json)

## Architecture

- `public/the-crab.mp3`: transcode of the m4a (made with ffmpeg) that the page plays.
- `public/timeline.json`: sections and lyric lines with start/end in seconds, plus a per-section bpm. The song's tempo drifts (about 132 BPM in verse 1 rising to about 137 by the end), so do not assume a constant-BPM grid. Section starts come from manual taps. Line starts for verses, choruses and the bridge come from forced alignment of the lyrics to the isolated vocals (confident in verses and bridge, weaker in choruses); intro and outro lines are still evenly spaced because the alignment was unreliable there. Sung lines often start before the downbeat tap (anacruses), so line starts can precede section starts by up to about 0.5 s. The ending: chorus 5 (120.5-148.5 s) is two chorus repeats, the outro is one more (148.5-162.84 s), then a wordless "bada da da" vocalise (162.84-179.25 s; the placeholder line text is not real lyrics and the lyrics file doesn't cover it), and a big synth stab at 179.25 s (found by onset detection) starts a short Finish section. The lyrics are repeated per section from the lyrics file.
- `public/timeline.json` `grid.beats`: the beat grid, one time per beat (DP beat tracking of the full mix, lightly smoothed). Beat 0 is the first downbeat; it is a constant 4/4 count, so sections land on beats 16 (verse 1), 48, 80, 112, 144, 176, 207 (bridge), 239, 266, 328 (outro), 360 (bada da da), 396 (finish stab). All video timing is in these beats. The intro has no vocals (the vocal stem is silent there), and verse 1 line 1 starts at 6.61 s, before the section tap.
- `src/timeline.ts`: `beatAt` / `timeOfBeat` on the grid, and `momentAt(timeline, t)`.
- `src/draw.ts`: `makeRenderer(timeline, shots)` returns a pure function of audio time to pixels. Visuals are stepped at 12 fps, with the step grid restarting on every beat and every cut so hits land on the beat. It redraws only when the stepped frame changes. After beat 399 it fades (1.5 s) to an end card of Clawdia on white, which holds for 1 s; `renderer.length` (about 183.07 s) is the full running time, past the end of the audio (181.49 s). The player runs a timer through that silent tail, and the export pads the audio with silence (`apad`).
- Site pages: `index.html` is the front page (thumbnails in `public/thumbs/`, stills taken from the render) linking to `video.html` (the player), `find-your-mate.html` (the game), `singer.html`, `scenery.html`, `crowd.html` and `about.html` (the writer's own account of how it was made, in their words; edit the HTML directly). Each demo page has a home link.
- `src/main.ts`: the video player on `video.html`: 16:9 box, start/replay button, seek bar with section ticks and hover tooltip, volume, full screen, auto-hiding controls, rAF loop. Keys: Space/K play, arrows seek 5 s, `,`/`.` seek one beat, M mute, F full screen, D debug overlay, B mark, C copy marks. `?t=seconds` seeks on load; `window.crab` exposes the audio and renderer. A header switch flips between Live and the rendered video on YouTube (privacy-enhanced embed of xD7kA0Fjwpg, started at the live position; the choice is remembered, `?mode=youtube` forces it). While playing live it counts new paper frames drawn per second of song (healthy is 12+); two 3 s windows below 8.5 show a nudge offering YouTube (dismissal lasts the session). The night choruses took ~100 ms a frame on the development Mac, so the nudge can fire there. `?slowdown=ms` adds busy work per frame to test it.
- Analytics: GoatCounter (site code `ukslim`). Every published page has the count.js tag in its `<head>` for page views (count.js ignores localhost); `export.html` doesn't. `src/analytics.ts` sends events as playback carries the playhead past 20/40/60/80/100% of the running time, once each per page load, with paths like `/the-crab/video/live-progress-40` or `.../youtube-progress-40`. Seeking past a mark doesn't count it. YouTube progress comes from the embed's postMessage `infoDelivery` (the iframe has `enablejsapi=1`).
- `find-your-mate.html` + `src/game/`: "Lost in the Crowd", a spot-your-mate score attack linked from the front page (thumbnail `public/thumbs/game.jpg`, a still from the game). Each round is a fresh crowd: the mate on the card, lookalikes that differ in one or two visible features (`looks.ts`: hat, colours, pattern, hair, glasses, beard, hand prop, lei/scarf/bumbag; never legs or shoes, which the rows in front hide) and strangers at least three features away. The crowd and the lookalikes grow with the level, and the day turns to night. Finds add time and score (speed bonus, streak multiplier); wrong taps cost 3 s; a drone hint arrives after 8 s and locks on at 14 s (half points); Clawdia pops up every 20-30 s for a time bonus. The singer is on a big screen, lip-syncing via `vocals.ts`; the song loops underneath and drives the dancing through the beat grid. Tuning is in `TUNE` at the top of `main.ts`. Layout is computed from the window: a top row of card and screen, or a left column on short landscape screens. Fans are stored as fractions of the crowd area so resizes re-lay them. Best score and mute are in localStorage. GoatCounter events: `.../find-your-mate/start` and `.../find-your-mate/over-found-<bucket>`. `window.crabGame` has `mateHead()`, `tap(x, y)`, `advance(seconds)` and `bench()` for testing (rAF barely runs in a background tab).
- `src/video/vocals.ts`: crude lip-sync from the lyric lines on the beat grid (iambic lines: pickup half a beat before, stresses two beats apart; "THE CRAB!" on the downbeat, the crowd's "CRAB TEAM!" on beats 2-3; parentheses are crowd parts).
- `src/video/song.ts`: the song in beats: keyframed state, lyric events (drones, peacock, phones, photos, banner, pink, fourteen metres, red) found by matching lyric text, and generated singer and crowd choreography.
- `src/video/world.ts`: the two camera locations, 'stage' (over the crowd's backs) and 'crowd' (reverse angle, mirrored scenery, no stage), the crowd layout, Clawdia, the giant stage crab, drones and props, and named camera anchors. Small crowd figures are batched by row with one shadow per row for speed.
- `src/video/shots.ts` + `public/shots.json`: the camera. shots.json is GENERATED by `node tools/make-shots.ts` (keyframes for dayness, energy, crab size, crabs on sticks, Crab Team size, giant crab; hand-placed shots to the end of chorus 1; rule-based shots from the vocal phrases after that). Edit the script and rerun.
- `src/crowd/fan.ts`: the crowd character creator. `randomFan(seed)` assembles a person from parts (13 hair styles, 11 hats, 11 top patterns, legs, shoes, glasses, face paint, facial hair, accessories, props). The five story presets (bucket, glitter, beard, claws = Crab Team, steward) are laid over a random base by `makeFan(preset, seed)`; about 70% of the crowd is fully random. `crowd.html` demos every part (with per-part and outfit/face/colour shuffles), the moves and the mouth shapes. `src/props/`: Clawdia, drone, peacock, photo, banner.
- `src/singer/`, `src/scenery/`: the singer puppet and the festival scenery (each has a demo page, singer.html and scenery.html). Scenery accepts a camera `view` so zoomed shots render at screen resolution.
- Offline render (dev only, not in the build): with `npm run dev` running, open `/export.html` (or `/export.html?auto=1&fps=24`). It draws every frame and the dev server pipes raw frames into ffmpeg with the song, writing `render/the-crab.mp4` (1080p24 takes about 3-4 minutes).

## Contents

- `The Crab.m4a`: the finished song (Opus audio in an MP4 container, 48 kHz stereo, ~2.8 MB). Browsers differ in Opus-in-MP4 support (Safari is the weak spot), so transcode a copy (e.g. to .mp3 or .ogg/.webm with ffmpeg) if playback fails. Keep the original untouched.
- `The Crab Lyrics.md`: lyrics, structure map and brief. It is the spec for the video's timing and content.

## Song structure (drives the video's timeline)

Sections, in order: Intro (crowd vamp, 4 bars), Verse 1, Chorus 1, Verse 2, Chorus 2, Verse 3, Chorus 3, Bridge (half-time, narrator nearly spoken, 8 bars), Chorus 4 (deadpan, sparse, builds), Chorus 5 (full band), Outro (open-ended, fade or single shout).

- About 120-130 BPM, 4/4. Each lyric line is two bars; verses and choruses are 8 bars.
- Choruses repeat the call and response "THE CRAB! (CRAB TEAM!)" twice, then a third line that changes each time, then the fixed line "We're all out looking for the crab!". The changing line goes true (paper and paste), wrong (pink, fourteen metres), official (assessed), then correct (red).
- The crowd response "CRAB TEAM!" should visually grow from one or two voices in Chorus 1 to a full crowd by Chorus 3.
- Exact section timestamps are not recorded anywhere. Derive them from the audio (listening, waveform or beat analysis), then store them in one data file (e.g. a timeline of lyric lines with start/end times) that the video reads. Do not hard-code timings in render code.

## Creative constraints from the brief

- Tone is joyful and slightly baffled, never sarcastic. The narrator delights in strange facts and never explains or debunks them.
- The visuals and lyrics must not explain the song's source. The story reveal belongs only in the video description or sleeve note, in the writer's own words: "I wrote this after reading Crab" (john.hartnup.uk/fiction/crab/). Keep it plain, with no summary and no explanation of the jokes.
- Names: only "Clawdia" (the crab, sung as two syllables, CLAWD-ya) appears. Malcolm, Dee, HALYARD and the afterword are deliberately left out.
- Lyric imagery is concrete and gnomic (colour card, drones scanning, a screaming peacock, phones, photos shrinking, a steward, a pint). Visuals may draw on these images, but nothing should explain them.
- The lyrics file is the source of truth for lyric text. Do not edit the lyrics without being asked. Two open points in it are the writer's call: the exact wording of "At least," he said, "she knows she's red", and whether to keep the Crab Team gag.

## Audio analysis tools

`tools/separate_vocals.py` (Demucs htdemucs vocal stem) and `tools/align_lyrics.py` (torchaudio wav2vec2 forced alignment per section) produced the line times. They are one-off scripts with hard-coded scratchpad paths, so edit the paths before rerunning. They need a venv with torch, torchaudio, soundfile and demucs. Demucs's `sphn` dependency fails to build, so install demucs with `--no-deps` and call `demucs.pretrained`/`apply_model` directly, as the script does. Python 3.15 was used.
