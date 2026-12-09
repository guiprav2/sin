# Sin

**A synth and media sequencer that knows some music theory, and lets an AI agent sit in on the session.**

Sin runs in the browser. Write a riff once and have every copy follow your edits, try arpeggios without touching the notes, pick from hundreds of sampled instruments, and line it all up with recordings and video. Connect an agent, and you can say "make the bass funkier" while the loop keeps playing.

![Sin with Night Errand open: the arrangement on top, the note editor below it, and the sound controls at the bottom](media/screenshot.png)

- [Get started](#get-started)
- [Features, and what they do for you](#features-and-what-they-do-for-you)
- [The harness bridge: jamming with an agent](#the-harness-bridge-jamming-with-an-agent)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Good to know](#good-to-know)
- [Find your way around the code](#find-your-way-around-the-code)

## Get started

Open the project in Webfoundry and press **Preview**, or serve the folder yourself:

```sh
npx serve -s .
```

Press **Space**. Sin opens with a demo song, *Night Errand*. There are more in [`songs/`](songs); open them with **Song → Open song file**.

## Features, and what they do for you

### Linked groups: write it once, change it everywhere

Select some notes, press **Group**, and place copies wherever you want them.

| Feature | What it does for you |
|---|---|
| **Synced copies** | Fix a wrong note in one chorus and it's fixed in all of them. You never hunt down duplicates. |
| **Place copy at playhead** | Build a whole song out of a few ideas, quickly. |
| **Overlapping groups** | The end of a riff can also be the start of its answer. Phrases share notes, as they do in real music, and edits reach the copies of both. |
| **Create new group from this** | Keep the idea, lose the link. Make the last chorus different without disturbing the others. |
| **Ungroup this copy** | Turn one copy back into ordinary notes and leave the rest synced. |
| **Move or delete a whole copy** | Rearranging stays local: moving one verse doesn't drag the others along. |
| **Colors and names** | See the song's structure at a glance, and what an edit will affect before you make it. |

The rule to remember: **editing the notes changes every copy, and moving or deleting a whole copy changes only that one.**

### Music theory, built in

| Feature | What it does for you |
|---|---|
| **Key and scale** | Major, minor, dorian, phrygian, lydian, mixolydian and harmonic minor, with the scale shaded in the note editor. You can see which notes will fit. |
| **Scale only** | Notes you draw or drag land in the key, so experiments rarely sound wrong. Turn it off when you want the wrong note. |
| **Transpose** | Shift a phrase by a step or an octave. Steps can stay in the key, so a melody keeps its shape *and* its mood. |
| **Chord names** | Sin reads the chord in each bar, so you know what you wrote and what you're soloing over. |
| **Reverse** | Flip a phrase in time. A cheap, reliable way to get a second idea out of the first. |
| **Meter** | 2/4 to 7/4, for waltzes and odd grooves. |

### Arpeggios as an effect

Switch the arpeggiator on for one group or a whole track, and held chords play as patterns: up, down, both ways or random, over one to four octaves.

**Your chords stay chords.** The pattern is made during playback, so you can change its speed, reshape the harmony under it or switch it off, and the notes you wrote are still there. A faint preview shows what will sound.

### Mono and glide: notes that join

Switch **Mono** on in an instrument's rack, and the track plays one note at a time, the way a voice, a flute or an ocarina does. When a note starts as the last one ends, it's slurred to, the way a player connects notes:

- **If both notes come from the same recording,** the sounding note just changes pitch. Nothing new starts, so nothing can click.
- **If they come from different recordings** (some instruments are recorded separately every few notes), the old note fades out as the new one fades in, and the new note skips its attack.

Either way, the tiny gap you'd otherwise hear at every note, where one sample stops and the next is still fading in, is gone.

**Glide** adds a slide in pitch from each note into the next. A few tens of milliseconds sounds like a singer connecting notes; much faster than that, the slide can sound like a little snap at the start of each note.

**To write a slur,** make the notes touch, or overlap them a little. A gap between them still sounds as a breath.

### Writing and editing notes

| Feature | What it does for you |
|---|---|
| **Select, draw and erase tools** | Work by mouse, with each tool one key away. |
| **Range selection** | Drag across notes, or along the bar numbers to grab everything in those bars. |
| **Move notes together** | Drag a selection, or nudge it by a step or a bar, and its inner timing holds. |
| **Cut, copy, paste and duplicate** | Reuse a phrase as independent notes, for when you don't want a link. |
| **Velocity lane** | Shape loudness note by note. It's the difference between programmed and played. |
| **Snap** | Quarter, eighth or sixteenth notes for tight rhythm, or off for loose timing. |
| **Zoom and scroll** | Go from two bars of detail to sixteen bars of context. |
| **Undo and redo** | Up to 200 steps, agent edits included. Try the bold thing. |

### Sounds

| Feature | What it does for you |
|---|---|
| **Built-in synth** | Two oscillators, a filter and an envelope: enough for basses, leads and pads, with knobs that show their values. |
| **Built-in drums** | A beat straight away, with nothing to load. |
| **Two SoundFonts included** | Nearly 600 presets, from grand pianos to drum kits, with no shopping for samples. |
| **Add your own SoundFont** | Bring any SF2 or SF3 file. It stays in your browser for next time. |
| **Sound search** | Type "harp", click, hear it. |
| **Shape knobs** | Tune, darken, soften or lengthen any sampled instrument without leaving the song. |
| **Loads only what you play** | The included fonts are about 72 MB, but Sin fetches just the pieces your song uses. |
| **Volume, delay and reverb per track** | Give each part its own place in the mix. Delay follows the tempo. |
| **Mute and solo** | Hear one part alone, or the song without it. |

### Arranging, recording and media

| Feature | What it does for you |
|---|---|
| **Arrangement view** | The whole song on one screen. Drag copies and clips to restructure it. |
| **Looping** | Loop the selection or the whole song and edit while it plays. Changes come in live. |
| **Letter-key piano** | Three rows of letter keys play the song's scale, so every note fits the key. Hold Shift as you play to write the notes at the playhead. |
| **Note recording** | Play the letter keys, the on-screen piano or a MIDI keyboard. Takes snap to the grid, so rough timing is fine. |
| **Microphone recording** | Catch a vocal or a hummed idea on an audio track, in place. |
| **Audio clips** | Drop in a file and it lines up with the beat, with its waveform showing. |
| **Video clips** | Drop in a video and it plays in sync: score a scene while you watch it. |

### Saving and sharing

| Feature | What it does for you |
|---|---|
| **Autosave** | Close the tab, come back, carry on. |
| **Song files** | Small JSON files, easy to back up, version and send. |
| **WAV, MP3 and OGG export** | WAV for full quality, to take into another program. MP3 (192 kbit/s) or OGG Vorbis to share, or to drop straight into a game or website. |
| **Local by default** | No account, and Sin doesn't upload your songs or recordings. |

## The harness bridge: jamming with an agent

Most AI music tools take a prompt and hand back a finished recording. **The bridge puts the agent inside your session instead.** It works on the same notes, groups, sounds and mixer you do, so everything it makes is yours to open up, change or undo.

### Why work this way

- **You hear it happen.** Set a loop and let it run while the agent writes ahead of the playhead.
- **You can point.** The agent sees your selection, so "make *this bit* sadder" works.
- **You get notes, not a recording.** Like the bass line but not bar 7? Change bar 7.
- **You can always go back.** Each edit is one undo step, and a batch of any size is still one step.
- **You keep the wheel.** The agent waits while you're dragging, and stopping playback never waits for its other work.
- **You're the ears.** The agent reads notes and measures loudness. Taste stays with you.

### Connect one

```sh
npm install       # the first time
npm run bridge
```

Keep Sin open in Webfoundry's preview or on `localhost`, and it connects within a few seconds. **Click the page once**, because browsers won't play sound until you do. If several Sin pages are open, the newest one answers.

Then point any agent that can run commands at this folder. For example:

> Read the harness bridge section of README.md, then run `node bin/sin.mjs ops` and `node bin/sin.mjs state.get`. Let's jam.

### Things to ask for

| You say | What the agent can do |
|---|---|
| "Make the bass funkier" | Pick a slap bass and write a syncopated line over your chords as a linked group, in one undo step |
| "Match the drums" | Read the new bass, lock the kick to it, and add ghost notes and fills |
| "Undo the funky funk" | Take back the whole thing at once |
| "Give me four versions of this" | Fork your selection into separate groups to compare |
| "Compose something, and let me hear it being written" | Start a loop and add parts bar by bar |
| "The lead's getting lost" | Export each track, measure its loudness and rebalance |

The songs in [`songs/`](songs) came out of sessions like these.

### A good agent loop

1. **Look.** `state.get` returns the song, tracks, groups, playback and the user's selection.
2. **Read.** `notes.list` shows the parts that matter. Trust the notes over the key setting: changing the key doesn't move them.
3. **Write.** Send related edits as one `batch`. It's all or nothing, so a mistake leaves the song as it was.
4. **Check.** Export and measure the levels, but not while the user's listening: rendering is heavy, and it happens in their tab.
5. **Say what changed,** and let the user judge.

Two habits help: save `song.get` to a file before replacing a song, and use groups for anything that repeats, so the user can edit it easily later.

### Commands

```sh
node bin/sin.mjs ops                                   # every operation, with its arguments
node bin/sin.mjs state.get
node bin/sin.mjs transport.loop '{"from":"1.1","to":"5.1"}'
node bin/sin.mjs transport.play

node bin/sin.mjs batch - <<'JSON'
{"ops": [
  {"op": "track.add", "args": {"type": "synth", "name": "Pad", "rev": 0.5}},
  {"op": "sound.set", "args": {"track": "Pad", "font": "generaluser", "bank": 0, "prog": 89}},
  {"op": "notes.add", "args": {"track": "Pad", "group": "Pad chords", "notes": [
    {"p": "A3", "s": "1.1", "d": 32}, {"p": "C4", "s": "1.1", "d": 32}, {"p": "E4", "s": "1.1", "d": 32}
  ]}}
]}
JSON
```

- **Times** are in ticks, 8 to a quarter note, or `"bar.beat.sixteenth"` strings such as `"5.1"`.
- **Pitches** are MIDI numbers or names such as `"A4"`.
- **Tracks and groups** go by name or id.
- **Notes** are chosen by `ids`, by group `copy`, or by range (`track`, `from`, `to`, `lo`, `hi`). With none of those, an edit applies to the user's selection.

| Family | Covers |
|---|---|
| `state` `ui` `view` | Overview, on-screen messages, scrolling, zoom, tools and snap |
| `song` `history` | Name, tempo, meter, key, new, open, export, undo and redo |
| `transport` `keys` | Play, pause, stop, seek, loop, record, and playing keys live |
| `track` `sound` `arp` | Tracks, mixer, instruments, synth knobs and arpeggios |
| `notes` `group` | Writing, every note edit, and linked groups |
| `media` `clip` | Audio and video |
| `batch` `ops` `ping` | Combining, discovering and testing |

### Over HTTP

You don't need the command-line tool. Anything that can make a web request can play:

```sh
# Run an operation
curl localhost:8786/rpc -d '{"op":"song.set","args":{"tempo":122}}'

# Export the whole mix, or just some tracks: format is wav (the default), mp3 or ogg
curl -o song.wav 'localhost:8786/file?op=song.export'
curl -o song.ogg 'localhost:8786/file?op=song.export&format=ogg'
curl -o rhythm.mp3 'localhost:8786/file?op=song.export&format=mp3&tracks=Bass,Drums'

# Import a recording
curl --data-binary @take.wav -H 'content-type: audio/wav' 'localhost:8786/file?op=media.import&track=Vocal&at=5.1&name=take.wav'

# See what the user's been doing (times in milliseconds)
curl 'localhost:8786/events?since=0'
```

`/events` reports edits, playback and connections, so an agent can react to what you play instead of waiting to be asked.

### How it works, and what can reach it

```
agent  ── HTTP ──>  bin/bridge.mjs  ── WebSocket ──>  Sin in your browser
                    127.0.0.1:8786                    lib/bridge.js → lib/harness.js
```

- **It's off until you start it.** Sin works fully without it.
- **It's local.** It listens only on your computer and refuses requests from outside websites.
- **It can't run arbitrary code.** Agents get a fixed list of musical operations.
- **It has no password.** Any program on your computer can use it while it's running, so stop it (Ctrl+C) when you're done.
- **The microphone is still yours.** The browser asks you before recording.

To add an operation, add an entry to `lib/harness.js`. It shows up in `ops` by itself.

## Keyboard shortcuts

On a Mac, use Cmd for Ctrl.

| Key | Action | Key | Action |
|---|---|---|---|
| Space | Play or pause | Ctrl+Z | Undo |
| Home | Back to start | Ctrl+Shift+Z, Ctrl+Y | Redo |
| 1 / 2 / 3 | Select / draw / erase | Ctrl+C / X / V | Copy / cut / paste |
| ← → | Nudge in time | Ctrl+D | Duplicate |
| Ctrl+↑ ↓ | Transpose a step | Ctrl+G | Group |
| Ctrl+Shift+↑ ↓ | Transpose an octave | Ctrl+A | Select the track's notes |
| Esc | Clear the selection | Delete | Delete the selection |

### The letter-key piano

The letter keys play the selected track, in the song's key and scale:

| Keys | Play |
|---|---|
| A S D F **G** H J K | The scale around middle C, which is on G |
| Q W E R **T** Y U I | The same, an octave up |
| Z X C V **B** N M , | The same, an octave down |
| ↑ ↓ | Move all three rows an octave |

The **Keyboard** display at the top shows the note G plays. If the key leaves out C, G plays the next note up. On a drum track, A to K play the kit from the kick up, and Q plays the crash.

**Hold Shift as you play to write notes.** When the song is stopped, the playhead starts at the nearest grid line and runs at the song's tempo while you hold the keys. Each note starts and ends on the Snap grid, rounded to the nearest line, and lasts at least one grid step. After you let go, the playhead waits where your notes end, so the next Shift note follows on. Hold several keys for a chord. One Ctrl+Z undoes everything you wrote before letting go. While the song plays, Shift writes at the playing position.

## Good to know

- **Export is audio only.** There's no video export yet.
- **Song files don't include media.** Imported audio, video and your own SoundFonts stay in the browser you added them to.
- **Autosave keeps one song.** Save a song file before starting another.
- **Undo history** is cleared when the page reloads.
- **Microphone and MIDI recording** haven't been tested on real hardware yet.
- **Tempo and key** apply to the whole song.

## Find your way around the code

| Path | What's there |
|---|---|
| `pages/index.html` | The app's page |
| `pages/ref.html` | The original static design, for reference |
| `controllers/App.js` | Editing, playback, recording and everything on screen |
| `lib/encode.js` | WAV, MP3 and OGG export (MP3 and OGG through `lib/vendor/wasm-media-encoders`, WebAssembly builds of LAME and libvorbis) |
| `lib/groups.js` | Linked groups |
| `lib/music.js` | Scales, chords and arpeggios |
| `lib/engine.js` | Synth, drums, mixer and effects |
| `lib/soundfont.js` | SF2 and SF3 loading and playback |
| `lib/song.js` | Song format and the demo song |
| `lib/media.js` | Audio and video files |
| `lib/harness.js`, `lib/bridge.js`, `bin/` | The harness bridge |
| `soundfonts/` | The included SoundFonts and their licenses |

Working on Sin with an agent? Have it read [AGENTS.md](AGENTS.md) first.

## Credits

- **[GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS)** by S. Christian Collins ([license](soundfonts/generaluser-LICENSE.txt))
- **[MuseScore General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/)**, adapted by S. Christian Collins from Michael Cowgill's mono version of FluidR3 by Frank Wen ([license](soundfonts/musescore-LICENSE.md))
