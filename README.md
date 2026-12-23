# Sin

**A synth and media sequencer that knows some music theory, and lets an AI agent sit in on the session.**

Sin runs in the browser. Write a riff once and have every copy follow your edits, try arpeggios without touching the notes, pick from hundreds of sampled instruments, and line it all up with recordings and video. Connect an agent, and you can say "make the bass funkier" while the loop keeps playing.

**New here?** Watch [Sin at a glance](docs/tour/sin-tour-0-sin-at-a-glance.mp4), and hear one bar become a song in 90 seconds.

![Sin with Night Errand open: the arrangement on top, the note editor below it, and the sound controls at the bottom](media/screenshot.png)

- [Get started](#get-started)
- [The tour, and what each feature does for you](#the-tour-and-what-each-feature-does-for-you)
  - [Part 0: Sin at a glance](#part-0-sin-at-a-glance)
  - [Part 1: Meet Sin](#part-1-meet-sin)
  - [Part 2: Chords and the synth](#part-2-chords-and-the-synth)
  - [Part 3: A melody and its variations](#part-3-a-melody-and-its-variations)
  - [Part 4: The agent joins in](#part-4-the-agent-joins-in)
  - [Part 5: The score and the next chord](#part-5-the-score-and-the-next-chord)
  - [Part 6: One bar becomes a whole song](#part-6-one-bar-becomes-a-whole-song)
- [The harness bridge: jamming with an agent](#the-harness-bridge-jamming-with-an-agent)
- [Live sessions: one song, several people](#live-sessions-one-song-several-people)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Good to know](#good-to-know)
- [Find your way around the code](#find-your-way-around-the-code)
- [License](#license)

## Get started

You need [Node.js](https://nodejs.org) 18 or newer, and a browser.

```sh
git clone https://github.com/guiprav2/sin.git
cd sin
```

**With an agent (recommended).** Open your favorite coding harness in the folder (Sin works best with [Claude Code](https://claude.com/claude-code)) and ask it to:

> start everything up

It serves Sin, starts the [harness bridge](#the-harness-bridge-jamming-with-an-agent) and opens Sin in your browser. **Click the page once**, because browsers won't play sound until you do, and press **Space**. Then just say what you want to hear.

**On your own.** Run `npm start`. It does the same, and Ctrl+C stops it.

Sin opens with a demo song, *Night Errand*. There are more in [`songs/`](songs), including *Lantern in the Fog* from the tour below, and *Bubblegum Thoughts in My Head*, a lo-fi song with a sung voice (see [Singing](#singing): it needs the bridge; Guide Vocal: Hoshino Hanami (DiffSinger), 声質変換：つくよみちゃん公式RVCモデル). **Song → Open song…** lists them all, with their tempo and key, and opens one with a click; **Load from file…** there opens a song file of your own (Undo brings back the song you had). Add a song of your own to the list by putting its file in `songs/` and a line for it in `songs/index.json`.

### Starting everything up (for agents)

When the user asks to start Sin, or to "start everything up":

1. Run `npm start` from the repository root **in the background**: it keeps running. The first run installs dependencies by itself. It serves the app on `http://localhost:8780/app.html` (and its landing page on `/`), starts the bridge on `127.0.0.1:8786`, and opens the browser. If something already runs on either port, it says so and reuses it.
2. Wait for the line `Sin is at http://localhost:8780/app.html`, then run `node bin/sin.mjs ping` every few seconds until it prints `pong` (the page connects within a few seconds of opening). If no browser opened, give the user the URL.
3. Tell the user to click the page once, so the browser allows sound.
4. Run `node bin/sin.mjs ops` and `node bin/sin.mjs state.get`, and read [The harness bridge](#the-harness-bridge-jamming-with-an-agent) below before changing anything.
5. **Before your first change in a session, ask the user whether you should control looping and playback,** so they can hear each change as you make it. If yes, loop the bars you're working on (`transport.loop`), keep Sin playing (`transport.play`), move the loop as the work moves, and stop when they ask. If no, leave playback and the loop to them: never start, stop, seek or change the loop yourself. Then you're ready to jam.

Ports can be changed with `SIN_PORT` and `SIN_BRIDGE_PORT`, and `SIN_OPEN=0` skips opening the browser.

## The tour, and what each feature does for you

**You can also play every part inside a real Sin:** open `http://localhost:8780/`, Sin's landing page, or go straight to one with `http://localhost:8780/app.html?tour=1` (0 to 6). Click anything during a tour and it waits while you try things, then puts them back when it goes on. With `?tour` in the address there's no Song menu: Sin saves nothing, can't open or export songs, and leaves the song you're working on alone.

Start with the 90-second glance. Then Parts 1 to 4 build one song, *Lantern in the Fog*, from a blank page while it loops: everything happens live, and you hear each change as it's made. Part 5 starts another song to show the score and the chords, Part 6 grows a whole song from a single bar, and Part 7 gives two tiny songs words and voices. After each video comes a reference for the features it shows. *Lantern in the Fog* is in [`songs/`](songs), so you can open it and pick it apart.

### Part 0: Sin at a glance

[![Part 0: Sin at a glance (90 seconds)](docs/tour/sin-tour-0-sin-at-a-glance.jpg)](docs/tour/sin-tour-0-sin-at-a-glance.mp4)

Five notes become a song with a verse, a chorus and a small band, and the music never stops. Start here, then take the parts below at your own pace. [Part 6](#part-6-one-bar-becomes-a-whole-song) builds the same song slowly and explains each step.

To watch it play itself in your own Sin, run `node docs/tour/at-a-glance.mjs` with the page open. Leave playback alone while it runs, because it follows the playhead.

### Part 1: Meet Sin

[![Part 1 of 4: Meet Sin (5 min)](docs/tour/sin-tour-1-meet-sin.jpg)](https://sin-music.netlify.app/docs/tour/sin-tour-1-meet-sin.mp4)

A look around with the finished song playing, then a blank song: a heartbeat drawn on the drums note by note, turned into a pattern, copied across eight bars, and edited once to change every copy.

**Around the screen:** the tracks and the whole song in miniature at the top, the selected track's notes in the middle, and its sound along the bottom. The display shows where the playhead is, the tempo, the meter and the key. The loop button repeats the bars under the yellow line.

#### Writing and editing notes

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

#### Linked patterns: write it once, change it everywhere

Select some notes, press **Pattern**, and place copies wherever you want them.

| Feature | What it does for you |
|---|---|
| **Synced copies** | Fix a wrong note in one chorus and it's fixed in all of them. You never hunt down duplicates. |
| **Place copy at playhead** | Build a whole song out of a few ideas, quickly. |
| **Variations** | Reverse a copy, transpose it (by steps in the key, or semitones) or crop it to part of the pattern, and it stays linked. Rewrite the original and the backwards, higher or shorter answer follows. Edits made in a variation go back to the original too. |
| **Develop a motif** | The composer's classics, still linked: **Invert** turns a copy upside down in the key, **Speed** stretches or squeezes it (augmentation and diminution), and **Follow** shares only the rhythm, or only the pitches, so the other half can be its own. |
| **Fit to the chords** | Write a riff once and let its copies move with the harmony: bass lines follow the root, chords and melodies go to the nearest notes that fit. Change a chord, and every fitted copy changes with it. |
| **Overlapping patterns** | The end of a riff can also be the start of its answer. Phrases share notes, as they do in real music, and edits reach the copies of both. |
| **Create new pattern from this** | Keep the idea, lose the link. Make the last chorus different without disturbing the others. |
| **Unlink this copy** | Turn one copy back into ordinary notes and leave the rest synced. |
| **Move or delete a whole copy** | Rearranging stays local: moving one verse doesn't drag the others along. |
| **Colors and names** | See the song's structure at a glance, and what an edit will affect before you make it. |

The rule to remember: **editing the notes changes every copy, and moving or deleting a whole copy changes only that one.**

### Part 2: Chords and the synth

[![Part 2 of 4: Chords and the synth (4 min)](docs/tour/sin-tour-2-chords-and-the-synth.jpg)](https://sin-music.netlify.app/docs/tour/sin-tour-2-chords-and-the-synth.mp4)

A pad of slow chords, drawn by hand and named by Sin, then the built-in synth: waveforms, tuning, the filter, the envelope, volume, delay and reverb, each turned while the chords play so you hear what it does.

#### Music theory, built in

| Feature | What it does for you |
|---|---|
| **Key and scale** | Major, minor, dorian, phrygian, lydian, mixolydian and harmonic minor, with the scale shaded in the note editor. You can see which notes will fit. |
| **Scale only** | Notes you draw or drag land in the key, so experiments rarely sound wrong. Turn it off when you want the wrong note. |
| **Transpose** | Shift a phrase by a step or an octave. Steps can stay in the key, so a melody keeps its shape *and* its mood. |
| **Reverse** | Flip a phrase in time. A cheap, reliable way to get a second idea out of the first. |
| **Meter** | 2/4 to 7/4, for waltzes and odd grooves. |

#### Sounds

| Feature | What it does for you |
|---|---|
| **Built-in synth** | Two oscillators, a filter and an envelope: enough for basses, leads and pads, with knobs that show their values. Besides saw, square and sine, an oscillator can be **Metal**, a struck blade or bell that rings out over the envelope's Decay (clangs, parries, gongs), **Noise**, which the note's pitch makes brighter or darker (swooshes, hiss, wind), or **Resonator**, an object struck or scraped, different on every hit: its pitch is its size, Release is how long it rings (short for wood, long for steel or glass), velocity is how hard it's hit, and Sustain above 0 scrapes it while the note is held (sword clashes, knocks, scrapes, gongs). |
| **Built-in drums** | A beat straight away, with nothing to load. |
| **Two SoundFonts included** | Nearly 600 presets, from grand pianos to drum kits, with no shopping for samples. |
| **Add your own SoundFont** | Bring any SF2 or SF3 file. It stays in your browser for next time. |
| **Sound search** | Type "harp", click, hear it. |
| **Shape knobs** | Tune, darken, soften or lengthen any sampled instrument without leaving the song. |
| **Loads only what you play** | The included fonts are about 72 MB, but Sin fetches just the pieces your song uses. |
| **Volume, delay and reverb per track** | Give each part its own place in the mix. Delay follows the tempo. |
| **Mute and solo** | Hear one part alone, or the song without it. |

### Part 3: A melody and its variations

[![Part 3 of 4: A melody and its variations (5 min)](docs/tour/sin-tour-3-a-melody-and-its-variations.jpg)](https://sin-music.netlify.app/docs/tour/sin-tour-3-a-melody-and-its-variations.mp4)

A music box melody, copied as variations that are transposed, reversed and cropped, and still follow every edit to the original. Edits made inside a variation flow back too. Then one copy is forked into a pattern of its own, another is unlinked into plain notes, and the [harness bridge](#the-harness-bridge-jamming-with-an-agent) gets its first mention.

#### Variations

**To make a variation,** select a copy that isn't the only one and use **Reverse**, **Invert**, **Transpose**, **Crop**, **Speed**, **Follow** or **Fit to the chords** under its name. It becomes a variation of another copy, its source. Cropping only trims: what's left stays where it was. A variation made from a variation keeps its shape. If you delete a variation's source, it follows another copy; if none is left, it becomes a pattern of its own.

### Part 4: The agent joins in

[![Part 4 of 4: The agent joins in (8 min)](docs/tour/sin-tour-4-the-agent-joins-in.jpg)](https://sin-music.netlify.app/docs/tour/sin-tour-4-the-agent-joins-in.mp4)

Over the bridge, the agent writes a bass with two deliberate mistakes and fixes them, a harp for the arpeggiator, and a cello for mono and glide. Then solo and mute, more of the editor, the letter-key piano, undo and redo, and exporting the song.

#### Arpeggios as an effect

Switch the arpeggiator on for one pattern or a whole track, and held chords play as broken chords: up, down, both ways or random, over one to four octaves.

**Your chords stay chords.** The pattern is made during playback, so you can change its speed, reshape the harmony under it or switch it off, and the notes you wrote are still there. A faint preview shows what will sound.

#### Mono and glide: notes that join

Switch **Mono** on in an instrument's rack, and the track plays one note at a time, the way a voice, a flute or an ocarina does. When a note starts as the last one ends, it's slurred to, the way a player connects notes:

- **If both notes come from the same recording,** the sounding note just changes pitch. Nothing new starts, so nothing can click.
- **If they come from different recordings** (some instruments are recorded separately every few notes), the old note fades out as the new one fades in, and the new note skips its attack.

Either way, the tiny gap you'd otherwise hear at every note, where one sample stops and the next is still fading in, is gone.

**Glide** adds a slide in pitch from each note into the next. A few tens of milliseconds sounds like a singer connecting notes; much faster than that, the slide can sound like a little snap at the start of each note.

**To write a slur,** make the notes touch, or overlap them a little. A gap between them still sounds as a breath.

#### Arranging, recording and media

| Feature | What it does for you |
|---|---|
| **Arrangement view** | The whole song on one screen. Drag copies and clips to restructure it. |
| **Looping** | Loop the selection or the whole song and edit while it plays. Changes come in live. |
| **Letter-key piano** | Three rows of letter keys play the song's scale, so every note fits the key. Hold Shift as you play to write the notes at the playhead. |
| **Note recording** | Play the letter keys, the on-screen piano or a MIDI keyboard. Takes snap to the grid, so rough timing is fine. |
| **Microphone recording** | Catch a vocal or a hummed idea on an audio track, in place. |
| **Audio clips** | Drop in a file and it lines up with the beat, with its waveform showing. |
| **Video clips** | Drop in a video and it plays in sync: score a scene while you watch it. |

#### Saving and sharing

| Feature | What it does for you |
|---|---|
| **Autosave** | Close the tab, come back, carry on. |
| **Song files** | Small JSON files, easy to back up, version and send. |
| **Open song…** | The demo songs, with a line about each, one click away, and **Load from file…** for your own. |
| **WAV, MP3 and OGG export** | WAV for full quality, to take into another program. MP3 (192 kbit/s) or OGG Vorbis to share, or to drop straight into a game or website. |
| **Sections** | Label stretches of the song ("Chorus", "Level up") in the row under the arrangement's bar numbers: **Add section** labels the loop, or the playhead's bar. Click a label to jump there, rename it, loop it or copy it. The side panel shows all that and more for a picked label: export it, take the label off and keep the music, or delete the section with everything that starts in it, on every track (the space stays empty). With no notes selected, the **Delete** key does that too. Double-click it to select all of the current track's notes in it. Ctrl- or Shift-click labels to pick several. Labels also show above the note editor. |
| **Side panel** | Everything you can do with what's selected, in words: a section, notes, a clip, a pattern copy, or the track. |
| **Export by section** | When a song has sections, export asks whether you want the whole song or just sections. Tick the ones you want, or pick their labels beforehand: one comes as its own file, several as a ZIP, and with none picked you get them all in a ZIP. Files are named after their labels in snake_case (`level_up.ogg`). Each file starts on its section's first note and runs until its echoes fade. Handy for game sound effects. |
| **Local by default** | No account, and Sin doesn't upload your songs or recordings. |

### Part 5: The score and the next chord

[![Part 5: The score and the next chord (7 min)](docs/tour/sin-tour-5-the-score-and-the-next-chord.jpg)](https://sin-music.netlify.app/docs/tour/sin-tour-5-the-score-and-the-next-chord.mp4)

A new song, *Sunday Letter*: a melody turns into sheet music as it's written, a piano joins on two staves, and Sin names the chords. Then it suggests what could come next, and four chords picked from its ideas finish the phrase.

To watch it play itself in your own Sin, run `node docs/tour/score-and-chords.mjs` with the page open. It brings your song back at the end. Space pauses, Right skips ahead, and Q stops.

#### Reading and finding chords

| Feature | What it does for you |
|---|---|
| **Live score** | See the selected track as sheet music, right above its notes and redrawn as you edit: clefs, key signature, beams, ties, voices and drum notation are worked out for you. Click a written note to select it, and press **Score** to hide it. Rhythms are tidied to what a musician would write, and it's easiest to read at 8 bars or fewer. |
| **Chord names** | Read the harmony above the notes, with changes inside a bar and passing notes left out. Click a chord to see its notes or correct it, or drag along the row to name some beats yourself. Turn off **Listen to it for chords** on a track whose melody confuses things. |
| **Next chord** | Press **Chords** and hear what could come next, grouped by feel: come home, move away, build tension, surprise me. Each is played after the bar before it, with a line on why it works, and the circle of fifths shows how far from home it is. **Plain** holds the chord; **In style** plays it the way the track has been playing. **Add** writes it as a pattern. |

### Part 6: One bar becomes a whole song

[![Part 6: One bar becomes a whole song (6 min)](docs/tour/sin-tour-6-one-bar-becomes-a-whole-song.jpg)](https://sin-music.netlify.app/docs/tour/sin-tour-6-one-bar-becomes-a-whole-song.mp4)

Five notes turn into *One Bar*, a verse and a chorus for four players. The bar is fitted to four chords, with colors showing what each note does. Then it's turned upside down, slowed down and given a second voice. The verse is copied and gets new chords, and at the end one changed note is heard all through the song.

To watch it play itself in your own Sin, run `node docs/tour/one-bar-song.mjs` with the page open. The same keys work as in Part 5.

#### Colors and voices

| Feature | What it does for you |
|---|---|
| **Roles** | Colors notes by what they are to the chord: root, third, fifth, seventh, passing through, or rubbing against it. When a chord changes, so do the colors, even for a note that stays. Select one note to read why, like "E is the third of C". The score is colored too. |
| **Add a second voice** | One click sings along with a pattern copy, a third or a sixth above or below. Over chord notes it finds another chord note, so it stays sweet when the chords change, and it follows every edit to the line. |
| **Counterpoint** | Writes one to three more voices against your melody, by the rules in Fux's *Gradus ad Parnassum*. See below. |

#### Counterpoint

Select a melody and click **Counterpoint** above the notes (the crossing arrows). Sin writes new voices against it, each on its own track with the same sound, and tells you whether every rule was kept. **Replace with another** gives a different take.

| Setting | Choices |
|---|---|
| **Your melody** (the cantus firmus) | The selected notes, everything on this track (or in the loop, if it's on), or one that Sin makes up in the key |
| **Species** | 1st, note against note. 2nd, two against one. 3rd, four against one. 4th, suspensions. 5th, all of them mixed. Free, where every new voice has its own rhythm |
| **Voices** | 2 to 4, with yours lowest, highest or in the middle. From the 1st to the 5th species, one new voice gets the species and the others go note against note |
| **Mode**, **New voices** | Another mode on the key's root, and how low and high the new voices may go |
| **Rules** | Classical, or relaxed: wider leaps, repeated notes and looser endings |
| **Dissonance** | What the species allows (passing notes, neighbors, suspensions), none at all, or freer, on the beat too |
| **Avoid parallel fifths and octaves** | On for the classical sound |
| **Count by** | Bars, half bars or beats of the song, or your own notes as Fux does. With bars, the new voices keep to the beat however your melody moves |
| **Fit the song's chords** | The new voices play the chords Sin hears in your other tracks, and pass between them by step. Where nothing else is playing, they go by your melody alone |
| **Copies** | Just this one, or with every copy: the voices come along wherever your melody's pattern is played |

The voices go on following your melody. Change its notes, and Sin changes the ones in the counterpoint that no longer fit, keeps the rest, and makes it all one undo step. Click a voice's pattern to see what it follows, or to **Stop following** and keep its notes for good. Notes you change by hand in a voice stay too, unless they break a rule when the melody changes.

A rule is only bent when Sin finds no way around it, and then it names the rule and the bar.

#### Turn a verse into a chorus

Pick a labeled section and click its **copy** button. Everything in it, on every track, is copied right after it (or to the end of the song, if something's already there), and the patterns stay linked. Give the copy new chords in the chord row, and the parts that follow the chords move with them, while the original stays as it was. Rewrite a note in the verse, and the chorus changes too.

#### Patterns that follow the chords

A copy with **Fit to the chords** on moves its notes from the chord the original is played over to the one at its own place. What was a chord note stays a chord note, and passing notes stay in between.

Sin hears the chords from everything *except* the fitted copies, plus any you set by hand. So there are two ways to lead:

- **Let a part lead.** Write the chords on one track, and fit the bass and the tune to it.
- **Let the chord row lead.** Fit every part, then click or drag along the chord row and pick the chords there. The whole band moves.

You can edit a fitted copy too: the original changes to whatever makes the note you asked for, or the closest there is.

### Part 7: Songs that sing

[![Part 7: Songs that sing (6 min)](docs/tour/sin-tour-7-songs-that-sing.jpg)](https://sin-music.netlify.app/docs/tour/sin-tour-7-songs-that-sing.mp4)

Two tiny songs, four bars each. In *Morning Light*, a melody is sketched on a stand-in, gets its words, and CHiAKi sings it in English; one word changes, and only its phrase is sung again. In *空に歌を* ("a song to the sky"), Hoshino Hanami sings in Japanese, and then two of Tsukuyomi-chan's RVC voices, 1 and soft, sing her take again in their own voices. Vocal: CHiAKi (DiffSinger); Guide Vocal: Hoshino Hanami (DiffSinger), 声質変換：つくよみちゃん公式RVCモデル.

Singing runs on your own computer, through the bridge, so this part is a video on the landing page rather than a Sin you can take over. To watch it play itself in your own Sin, install CHiAKi, Hoshino Hanami and Tsukuyomi-chan (**Voices…**), then run `node docs/tour/singing.mjs` with the page open. Phrases not sung before are sung as it goes, so the first time takes a few minutes longer than the video, which cuts out the waits. The same keys work as in Part 5. Everything about singing is in [Singing](#singing).

#### Singing at a glance

| Feature | What it does for you |
|---|---|
| **Voice track and sketch** | Write a sung part like any other: until you're happy with it, a stand-in instrument plays its notes and nothing is sung, so trying ideas costs nothing. |
| **Words on the notes** | One syllable a note. Double-click a note to type, and Tab moves on. The side panel lists each phrase with its words and whether it's sung yet. |
| **Sing what changed** | Change a note or a word and only that phrase goes back to the stand-in. **Sing** sings just the changed phrases (or the ones you've selected, in your order), and **Stop** cancels. |
| **Native languages** | English, Japanese in kana (one mora a note) or Brazilian Portuguese, whichever the singer's voicebank sings. |
| **RVC voices** | Sing the singer's take again in another voice, like Tsukuyomi-chan's five styles. Until it's done you hear the singer's own take, and going back to a voice you've heard is instant. |
| **Credits** | The panel shows how each voice's makers want to be credited, for the singer and the RVC voice together. |

## The harness bridge: jamming with an agent

Most AI music tools take a prompt and hand back a finished recording. **The bridge puts the agent inside your session instead.** It works on the same notes, patterns, sounds and mixer you do, so everything it makes is yours to open up, change or undo.

### Why work this way

- **You hear it happen.** Set a loop and let it run while the agent writes ahead of the playhead.
- **You can point.** The agent sees your selection, so "make *this bit* sadder" works.
- **You get notes, not a recording.** Like the bass line but not bar 7? Change bar 7.
- **You can always go back.** Each edit is one undo step, and a batch of any size is still one step.
- **You keep the wheel.** The agent waits while you're dragging, and stopping playback never waits for its other work.
- **You're the ears.** The agent reads notes and measures loudness. Taste stays with you.

### Connect one

`npm start` starts the bridge along with Sin (see [Get started](#get-started)). To run only the bridge, for a copy of Sin you serve some other way on `localhost`, use `npm run bridge`.

Sin connects within a few seconds. **Click the page once**, because browsers won't play sound until you do. If several Sin pages are open, the newest one answers.

**Using Sin at [sin-music.netlify.app](https://sin-music.netlify.app)?** It works with a bridge on your computer too. Run `npm run bridge`, then press **Bridge** at the top of Sin, and **Connect**. Your browser may ask whether the site can reach your computer. Sin never looks for a bridge there until you ask it to, and it remembers your choice. Safari doesn't allow it. If you host Sin somewhere else, start the bridge with `SIN_BRIDGE_SITES=https://your-site.example`.

Then point any agent that can run commands at this folder. For example:

> Read the harness bridge section of README.md, then run `node bin/sin.mjs ops` and `node bin/sin.mjs state.get`. Let's jam.

### Things to ask for

| You say | What the agent can do |
|---|---|
| "Make the bass funkier" | Pick a slap bass and write a syncopated line over your chords as a linked pattern, in one undo step |
| "Match the drums" | Read the new bass, lock the kick to it, and add ghost notes and fills |
| "Undo the funky funk" | Take back the whole thing at once |
| "Give me four versions of this" | Fork your selection into separate patterns to compare |
| "Answer the riff with itself, backwards and a third up" | Place a reversed, transposed variation that keeps following the riff |
| "Compose something, and let me hear it being written" | Start a loop and add parts bar by bar |
| "The lead's getting lost" | Export each track, measure its loudness and rebalance |
| "Show me how variations work" | Build a short song step by step, pointing at each control it uses and saying why |

The songs in [`songs/`](songs) came out of sessions like these.

### Ask it to show you around

The agent can point at anything on the page and explain it: a box of text appears beside the control, note or bar it's talking about, with a red ring around it, and the page scrolls to it first. Pair that with the agent turning the knob or playing the notes while the loop runs, and you see *and* hear what each thing does. The [tour videos](#the-tour-and-what-each-feature-does-for-you) were made exactly this way, with an agent driving Sin over the bridge.

**To show it what you mean, click it, then ask.** Sin tells the agent the last thing you clicked, so "this" works for any knob, button, note or bar. A plain click doesn't change a knob's value; dragging does.

| You say | What the agent can do |
|---|---|
| "What does this knob do?" (after clicking it) | Point at it, explain it, and sweep it from one end to the other so you hear the difference |
| "Where's the crop button?" | Select a copy so the pattern controls show, and point at Crop |
| "Walk me through the synth" | Go knob by knob, one tip at a time, waiting long enough between them to read and listen |
| "Explain what you just changed" | Point at each note, pattern or setting it touched, with a line on why |
| "Teach me patterns using my song" | Use your own riffs to show copies, variations, forks and unlinking, pointing at every step |
| "Give me a tour like the videos" | Build a short song from scratch, introducing each feature as it's used |

Tips stay up until the agent hides them or gives them a duration, so ask it to slow down, speed up or clear them whenever you like. For the operations behind this, see [Pointing at things](#pointing-at-things).

### A good agent loop

1. **Ask** once per session whether the user wants you to run looping and playback, so they hear changes as you make them. If not, don't touch the transport.
2. **Look.** `state.get` returns the song, tracks, patterns, playback and the user's selection.
3. **Read.** `notes.list` shows the parts that matter. Trust the notes over the key setting: changing the key doesn't move them.
4. **Write.** Send related edits as one `batch`. It's all or nothing, so a mistake leaves the song as it was.
5. **Check.** Export and measure the levels, but not while the user's listening: rendering is heavy, and it happens in their tab.
6. **Say what changed,** and let the user judge.

Two habits help: save `song.get` to a file before replacing a song, and use patterns for anything that repeats, so the user can edit it easily later.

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
  {"op": "notes.add", "args": {"track": "Pad", "pattern": "Pad chords", "notes": [
    {"p": "A3", "s": "1.1", "d": 32}, {"p": "C4", "s": "1.1", "d": 32}, {"p": "E4", "s": "1.1", "d": 32}
  ]}}
]}
JSON
```

- **Times** are in ticks, 8 to a quarter note, or `"bar.beat.sixteenth"` strings such as `"5.1"`.
- **Pitches** are MIDI numbers or names such as `"A4"`.
- **Tracks and patterns** go by name or id.
- **Notes** are chosen by `ids`, by pattern `copy`, or by range (`track`, `from`, `to`, `lo`, `hi`). With none of those, an edit applies to the user's selection.

| Family | Covers |
|---|---|
| `state` `ui` `view` | Overview, on-screen messages and tooltips, scrolling, zoom, tools and snap |
| `song` `history` | Name, tempo, meter, key, new, open, export (whole or by section), undo and redo |
| `chord` | The chords Sin hears, corrections, and ideas for the next one: list, set, suggest, try, add |
| `section` | Labeled stretches of the song: list, add, select, rename, move, remove the label, delete with its music |
| `transport` `keys` | Play, pause, stop, seek, loop, record, and playing keys live |
| `track` `sound` `arp` | Tracks, mixer, instruments, synth knobs and arpeggios |
| `notes` `pattern` | Writing, every note edit, linked patterns and their variations |
| `counterpoint` | Writing voices against a melody, by rule |
| `media` `clip` | Audio and video |
| `batch` `ops` `ping` | Combining, discovering and testing |

### Pointing at things

An agent can explain what it's doing as it does it. `ui.tip` puts a box of text beside any part of the page, rings that part in red, and scrolls it into view:

```sh
node bin/sin.mjs ui.tip '{"target":"Pattern-reverse","title":"Reverse","text":"This copy now plays backwards, and still follows the riff."}'
node bin/sin.mjs ui.tip '{"target":"PianoRoll-note--priff-t64-n60","text":"Watch this note","duration":4,"wait":true}'
node bin/sin.mjs ui.untip                              # hides every tip; {"id": 3} hides one
node bin/sin.mjs ui.targets '{"prefix":"Transport-"}'  # what there is to point at right now
```

- **A tip stays until `ui.untip`,** unless it has a `duration` in seconds. Add `wait: true` to get the answer only once the tip's gone, which paces a walkthrough.
- **`side`** is `auto` (the default), `top`, `bottom`, `left` or `right`. Several tips can show at once. Passing an existing `id` replaces that tip.
- **The target is brought into view first,** even when it isn't on the page yet. A note on another track selects that track, and a note past the bars or pitches shown scrolls the note editor to it. A menu item opens its menu. A tip whose target later scrolls away hides until it's back.
- **`target` can also be any CSS selector,** such as `#lcd`.
- **"This" is the last thing the user clicked.** `state.get` has `touched`, e.g. `{"target":"Output-knob--reverb","text":"Reverb 35%","secondsAgo":4}`, and each click is also a `touch` event on `/events`. Its `target` works as is in `ui.tip`. If it's old, or doesn't fit the question, ask the user to click what they mean.

Every part of the page has a semantic class, `Block-element--modifiers`. Names inside modifiers are snake_case: a track called "Deck A" is `trdeck_a`. Numbers are ticks (`t`), MIDI pitches (`n`) and bar numbers (`b`).

| Class | Points at |
|---|---|
| `Transport-play`, `Display-tempo`, `NoteTools-draw`, `SongMenu-item--save` | Buttons, fields and menu items |
| `TracksList-track--trlead`, `-name`, `-mute`, `-solo`, `-lane` (same modifier) | A track's row and its parts |
| `TracksList-track--trlead-t128` | A spot in a track's lane, at tick 128 |
| `TracksList-clip--trvocal-ctake_wav-t64` | A clip |
| `PianoRoll-note--priff-t64-n60` | A note: pattern Riff (left out for notes outside patterns), tick 64, pitch 60 |
| `PianoRoll-spot--trlead-t64-n60` | Where a note would go, to show where you're about to draw |
| `PianoRoll-scoreNote--priff-t64-n60`, `PianoRoll-score` | The same note in the written score, and the whole score |
| `PianoRoll-chord--b5-t128`, `PianoRoll-chord--t144` | A chord above the notes, by the tick it starts at (and its bar, if it starts one) |
| `NextChord-idea--gm7`, `NextChord-add`, `NextChord-circle`, `Chord-root` | Parts of the Chords panel |
| `Counterpoint-species`, `Counterpoint-write`, `Counterpoint-again` | Parts of the Counterpoint panel |
| `SectionEdit-removeLabel`, `NoteActions-duplicate`, `TrackActions-mute` | The side panel's buttons for the picked section, the selected notes and the track |
| `PianoRoll-key--n60`, `PianoRoll-bar--b5`, `PianoRoll-copy--priff-t64` | A piano key, a bar number, a pattern bar above the notes |
| `Pattern-reverse`, `Pattern-cropStart--crop`, `PatternList-item--priff` | Pattern controls, which show while a copy is selected |
| `Filter-knob--cutoff`, `Osc1-wave--saw`, `Arpeggiator-mode--up` | Rack controls, which show for the selected track's kind |
| `TracksList-eq--trlead`, `TrackActions-eq` | A track's EQ button, in its row and in the side panel |
| `TracksList-eqAll`, `EqEditor-bypass` | Hearing the song without any EQ, to compare |
| `EqEditor-preset`, `EqEditor-power`, `EqEditor-reset`, `EqEditor-save`, `EqEditor-curve` | The EQ editor, which opens for the selected track when pointed at (or `eq.open` another) |
| `EqEditor-point--mid`, `EqEditor-band--hp`, `EqEditor-knob--mid-gain` | A band's point on the curve, its column, and its knobs (`freq`, `gain`, `width` or `slope`) |

### Over HTTP

You don't need the command-line tool. Anything that can make a web request can play:

```sh
# Run an operation
curl localhost:8786/rpc -d '{"op":"song.set","args":{"tempo":122}}'

# Export the whole mix, or just some tracks: format is wav (the default), mp3 or ogg
curl -o song.wav 'localhost:8786/file?op=song.export'
curl -o song.ogg 'localhost:8786/file?op=song.export&format=ogg'
curl -o rhythm.mp3 'localhost:8786/file?op=song.export&format=mp3&tracks=Bass,Drums'

# Write a second voice against a pattern copy in fourth species, then replace it with another take
node bin/sin.mjs counterpoint.write '{"copy":"11/12","species":4}'
node bin/sin.mjs counterpoint.write '{"again":true,"species":4}'

# Label sections, then export each one as its own file, all in a ZIP
node bin/sin.mjs section.add '{"name":"Level up","from":"14.1","to":"14.3"}'
curl -o sfx.zip 'localhost:8786/file?op=song.exportSections&format=ogg'
curl -o two.zip 'localhost:8786/file?op=song.exportSections&sections=Level%20up,Heal'
# Or pick sections on the page and export those: one gives an audio file, several a ZIP
node bin/sin.mjs section.select '{"sections":["Level up"]}'
curl -o level_up.ogg 'localhost:8786/file?op=song.exportSelected&format=ogg'

# Import a recording
curl --data-binary @take.wav -H 'content-type: audio/wav' 'localhost:8786/file?op=media.import&track=Vocal&at=5.1&name=take.wav'

# See what the user's been doing (times in milliseconds)
curl 'localhost:8786/events?since=0'
```

`/events` reports edits, playback and connections, so an agent can react to what you play instead of waiting to be asked.

### Playing other synths over MIDI

While the bridge runs, a track can play an instrument in another program, like Surge XT or Vital, instead of one in Sin:

```sh
node bin/sin.mjs track.set '{"track":"Horn","midi":true}'
```

That makes a MIDI port called "Sin: Horn". Choose it as the MIDI input in the synth, and play. `midi.status` lists what's open, and `"midi":false` gives the track its Sin sound back.

- Each track gets its own port. Notes carry their velocity. Drum tracks use channel 10, the others channel 1.
- Mute and solo work. Volume, effects, mono and glide belong to Sin's own sounds, so set those in the synth.
- The synth's sound never passes through Sin, so exports use the track's Sin sound. To keep the synth's, record it in a program like Ardour.
- Without the bridge, the track plays its Sin sound.
- Renaming a track renames its port, so choose it again in the synth.
- It works on Linux and Mac. Windows doesn't let programs make their own MIDI ports.

### How it works, and what can reach it

```
agent  ── HTTP ──>  bin/bridge.mjs  ── WebSocket ──>  Sin in your browser
                    127.0.0.1:8786                    lib/bridge.js → lib/harness.js
```

- **It runs only while `npm start` (or `npm run bridge`) does.** Sin works fully without it.
- **It's local.** It listens only on your computer and refuses outside websites. The one exception is the deployed Sin (and any site you add with `SIN_BRIDGE_SITES`), which can connect as the page agents work on, but can't give commands.
- **It can't run arbitrary code.** Agents get a fixed list of musical operations.
- **It has no password.** Any program on your computer can use it while it's running, so stop it (Ctrl+C) when you're done.
- **The microphone is still yours.** The browser asks you before recording.

To add an operation, add an entry to `lib/harness.js`. It shows up in `ops` by itself.

## EQ: shaping each track's tone

Every track has an **EQ** button next to M and S, and one in the side panel. It opens the EQ editor for that track. The editor has seven bands: low cut, low shelf, three bells, high shelf and high cut. Drag a point on the curve (across for frequency, up and down for gain), or turn the knobs under it. Double-click a knob to reset it. **On/Off** bypasses the EQ and keeps its settings.

- **Presets:** pick one of the 20 built in, or type a name and **Save as preset** to use the same settings on other tracks in this song.
- **A preset is one thing wherever it's used,** like a pattern. Change it on one track and every track using it changes. **Make it this track's own** keeps the sound but stops changes from reaching the others.
- **Built-in presets** you've changed say "(changed)", and **Factory reset** puts them back on every track that uses them. Presets you saved can be renamed or removed. Tracks using a removed preset keep how it sounded.
- **To hear what the EQ does,** press **No EQ** above the track names (or in the editor). While it's light blue, every track plays without its EQ; press it again to bring the EQ back. Only you hear the difference: the song doesn't change, and exports keep the EQ. Tracks with an EQ show their **EQ** button in light blue.
- Exports play the EQ. In a live session, everyone who can edit can change any track's EQ, and everyone hears it.
- For agents: `eq.presets`, `eq.get`, `eq.set` (pick a preset, change bands, turn it on or off), `eq.save`, `eq.preset.set`, `eq.preset.reset`, `eq.preset.remove`, `eq.open`, `eq.close` and `eq.bypass`. See `node bin/sin.mjs ops`.

## Singing

[Part 7 of the tour](#part-7-songs-that-sing) shows it all in six minutes.

A **voice track** sings its notes. Each note carries a syllable of the lyrics, and Sin sings the track phrase by phrase: notes that run on, up to a rest of a beat or more, or a comma, full stop, ! or ?. The voice is a DiffSinger voicebank, **CHiAKi** unless you pick another (see "Voices" below), optionally sung again through an RVC voice. Each vowel starts on its note and lasts as long as the note does, and the consonants before it come just ahead of the beat, as a singer's do.

- **Writing a sung part:** add a **Voice** track (Add track → Voice). It starts out **sketching**: its notes play on an instrument (the panel's **Till sung**) and nothing is sung, so you can draw and move notes freely. **Double-click a note** to type its syllable where it shows: Enter or clicking away puts it on, Esc leaves it, and Tab goes on to the next note (Shift+Tab, the one before). Typing several (`Bub-ble gum`, `_` for words on one note, like `in_my`) fills the notes after it, one each. When it's ready, press the track's pencil (or **Sing it** in the panel), and the phrases are sung. Toggle back to sketch whenever you want to rework it: nothing is lost, and phrases already sung come back from the cache.
- **Words in another language:** the panel's **Words in** (or `voice.set` `lang`) offers the languages the singer sings natively, read from its voicebank: Hanami sings English and Japanese, CHiAKi Portuguese too. **Japanese** is written in kana, one mora a note (`か`, `しゃ`, `ん`), `ー` holding the last vowel and `、` or `。` ending a phrase; kanji aren't read. Each mora is looked up in the voicebank's own Japanese dictionary (`dsdict-ja.yaml`), so it gets the bank's Japanese sounds (Hanami's Japanese r is `rx`, not the English `r`); only what the dictionary lacks is made by rule (`bin/ja.mjs`). **Portuguese** is written as it's spelled, accents and all, split into syllables (`ja-ne-la`), and said the Brazilian way by `bin/pt.mjs` (`node bin/pt.mjs coração`).
- **Changing the RVC voice doesn't sing again:** the bridge keeps what the singer sang before any RVC voice (`.sin-bridge/singer/base/`, the last 400 phrases), so trying another RVC voice, or none, only runs the RVC pass.
- **Until the RVC voice is done,** a phrase plays as the singer sang it, without the RVC voice, rather than on the stand-in: as soon as the singer is done, and straight away when only the RVC voice changed (its piano roll label says so).
- **Nothing is sung by itself.** A phrase whose notes or words changed is *not sung yet*: it plays on the stand-in, striped in yellow, and the track's icon turns yellow. **Sing N changed phrases** in the panel (or `voice.sing`) sings them. To sing only some, and choose their order, select their notes or pattern copies first (Ctrl- or ⌘-click adds a copy): the button sings just those, in the order you picked them. **Stop singing** works the same way: the selected phrases, or with none selected, everything being sung (`voice.stop`). Phrases sung before, in any voice, come back from the caches without singing.
- **Singing needs the bridge** (`npm start`). The page shows what's going on. Phrases are striped while they're being sung, and the voice track's icon pulses. A finished phrase gets a line over its notes. The side panel lists every phrase with its state.
- **The first time anything is sung,** the bridge downloads what it needs into `.sin-bridge/singer/`, which git ignores: CHiAKi (about 450 MB, from [its Hugging Face page](https://huggingface.co/chiakic/chiaki-diffsinger), checked against the checksum published there), onnxruntime-node from npm, and misaki's English dictionaries. That takes a few minutes, and the phrases show how far it's got. `node bin/sing-install.mjs` does it ahead of time.
- **Each phrase takes 20 to 40 seconds to sing** on two cores, and the singer needs about 2 GB of free memory: phrases wait in line until there's that much. A sung phrase is kept in `.sin-bridge/sung/` by everything it's made from, so it's only sung again when one of its notes, words or the voice's settings change. Changing a note stops a phrase that no longer exists.
- **Until a phrase is sung**, its notes play on a stand-in, so you hear the melody right away: a soft synth by default, or the sound of one of the song's synth tracks, or silence (the panel's **Till sung**, or `voice.set` `stand`). It plays on the voice track's own channel, one note at a time.
- **Sung phrases are kept** by the bridge (`.sin-bridge/sung/`) and in the browser (IndexedDB, the last 600 heard), by everything that makes them: notes, words and voice. Going back to a voice you've heard them in, or reloading the page, brings them back at once. Only new notes, new words or a voice they've never been sung in sing again.
- **Lyrics:** `lyrics.set` writes a line over a track's notes, one syllable a note. A trailing `-` joins a syllable to the next note's (`Bub- ble- gum`), and `+` holds the syllable before it over another note. A note's `ph` says how its syllable sounds, in misaki's phonemes (like `bˈʌbᵊl`), when the dictionary gets it wrong.
- **Through an RVC voice:** a voice track can also have an RVC voice (the panel's **Voice**, or `voice.set` `rvc`, and `rvcKey` to shift it by semitones). The singer sings the phrase, and the RVC voice sings it again in its own voice, at the same pitch: ContentVec reads what's sung apart from who sings it, and the RVC voice sings that. ContentVec (360 MB, MIT) is downloaded the first time one is used. An RVC voice adds a few seconds to each phrase, and about 1 GB of memory.
- **The voice:** `voice.set` sets the vibrato (0 to 1 semitone), the drift (how far the pitch wanders, 0 to 30 cents) and the scoop (how far under its first note a phrase comes in, 0 to 2 semitones). 0 turns any of them off. `voice.status` says how every phrase is coming along, and with `wait` it waits for them.
- **Songs made with CHiAKi** may be used commercially, crediting "Vocal: CHiAKi (DiffSinger)" ("Guide Vocal: CHiAKi (DiffSinger)" through an RVC voice). Read `.sin-bridge/singer/ds/chiaki/terms.txt` for the rest. Its one rule that affects Sin: nobody may pass the voicebank on by itself, which is why each bridge downloads its own copy.

### Voices

A voice track's **Singer** (a DiffSinger voicebank), its **Mode** (for voicebanks with several voices, like Hanami's Root, Fragrance and Nectar) and its **Voice** (an RVC voice, or the singer's own) are picked in the side panel's Singing section, or with `voice.set` `singer`, `mode` and `rvc`. **Voices…** lists every voice Sin knows of (`bin/voices.mjs`, `voice.list`), with its terms, and installs them on the bridge's computer, into `.sin-bridge/singer/` (`ds/<id>/` for singers, `rvc/<Name>.onnx` for RVC voices). Each is downloaded from where its makers publish it, never from a copy of ours, and kept as it is:

- **Free** (Sin may download them for you): the singers CHiAKi, Hoshino Hanami, LEONA and Qixuan, and the RVC voice Tsukuyomi-chan (official, in her voice actor's own voice: five styles). Install, and credit them as the panel says. Hanami and LEONA's vocoder is non-commercial, so ask their maker before selling songs made with them.
- **Own risk**: free to download, but their terms limit what you may do: Canary and SPORE are non-commercial only, Nishiren Gard asks to be asked before being used in another program, or through an RVC voice. Sin shows their terms and installs them once you say you'll keep to them.
- **Download it yourself**: 爽やかな青年 (a young man's voice, by 松風, CC BY) and 式大元 (an old man's voice, made for singing), both on BOOTH, which needs you to sign in to download; and Amitaro's RVC voices: she asks that nobody but you download them, so **Its page** opens her page, and **Install the files…** installs the zips you got there: pick all five styles at once, or add the rest later (the button stays, and says how many are left). A window shows how each install goes; **Hide** leaves it going in the background.
- **Any other, at your own risk**: a link or a file of your own, from this computer's Sin only. A DiffSinger voicebank as OpenUtau takes it (a zip with `dsconfig.yaml`, even inside another zip), or an RVC voice: a `.pth` as RVC saves it, an `.onnx`, or a zip of them. **Many RVC voices online are clones of real people or characters made without their consent: what you do with one is on you.** Remove takes a voice off again.

From a terminal: `node bin/voices.mjs list`, `node bin/voices.mjs install <catalog id | https://… | file> [--agree] [--name Name]`, `node bin/voices.mjs remove <id or name>`. Voicebanks are hundreds of MB, so mind the disk.

How other voicebanks sing: Sin reads each one's `dsconfig.yaml` and feeds each model the inputs it asks for, so voicebanks made for OpenUtau work as they are, as long as they sing English in ARPAbet (with or without OpenUtau's `en/` prefix; a sound a voicebank lacks gets a stand-in). A voicebank without a vocoder of its own gets OpenVPI's (CC BY-NC-SA 4.0). One without a duration model gets a guess at its sounds' lengths, and one without a variance model sings without breathiness and tension curves.

How RVC voices are converted, with no Python: an RVC voice comes as a `.pth`, PyTorch's zip of a pickle and its weights. `bin/rvc.mjs` reads the pickle without running anything (only numbers, text, lists and tensors) and fills one of the templates in `bin/rvc/` with the weights. The templates are RVC's own network (MIT), exported to ONNX once per shape RVC trains (v1 and v2, 32, 40 and 48 kHz) by `bin/rvc/make-templates.py`, which needs torch and only has to be run to add a shape. Voices that don't follow pitch ("pitch-less") can't sing a melody, so Sin refuses them.

## Live sessions: one song, several people

Press **Share → Start a live session**, and send the links it gives you:

- **Copy edit link**: whoever opens it can change the song with you.
- **Copy listen link**: whoever opens it hears and watches the song as it changes, but can't edit it.

**On a VPN, a session may not connect.** Everyone's browser talks to the others directly (WebRTC): there's no server in between to pass the song along, and many VPNs block those direct connections. If someone can't join, turn the VPN off for a moment, on both ends.

It works from the tour too: click anywhere in a part to take over, and **Share** shows up, so friends can join you in the tour's song. Their links open Sin itself, not the tour. When the tour goes on, the session ends and the tour puts its song back.

Guests give their name before they join. Everyone sees what the others have selected, notes and sections, outlined in each person's color with their name next to it (and "You" next to your own), and a colored dot on the track each of them has picked.

Everyone hears the song on their own computer, and playback is shared: play, pause, stop, the loop and moving the playhead happen for everyone, and so do the keys someone plays (the letter keys, the on-screen piano or a MIDI keyboard) and the chords someone tries in the Chords panel. Playback stays roughly together, not sample-exact: a page that drifts more than about 150 ms off is brought back. Every change to the song shows up for everyone. Those with the listen link follow along and hear everything, but their own playing and playback stay on their computer. **Each person's undo takes back only their own changes**, wherever things have moved since: if someone moves a note you added and you undo, your note goes, and redo brings it back where they left it. Moves add up instead of overwriting each other, and a knob or a name that someone else has changed since is left alone.

The page that started the session is its host. It holds the song and saves it, and **its own song is the session's song**. A guest's own song stays safe in their browser and comes back when they press **Leave the session**, or when the host ends it. Reloading the host page carries on the same session with the same links, and a guest who reloads joins again as before, under the same name.

The host can take someone out of the session with **Remove** next to their name. They could come back from a new page with their link, so to keep someone from editing, press **New edit link** (it shows once someone has joined): the old edit link stops working, and those who joined with it can only listen until they get the new one. The listen link stays the same. Guests who need a copy can save a song file while they're in. Imported audio and video go from the host to guests by themselves; SoundFonts the host added by hand don't.

### Voice chat

Talk while you work. Before starting a session, the host chooses in the Share menu whether it has **voice chat** (on by default), and **who can speak**: **Everyone** (the default, listen-only guests too) or **Only those I let**. Both stay that way for the whole session.

- **Your microphone** is off until you turn it on: **Turn my microphone on** in the Share menu, or the microphone button next to **Share**. The browser asks to use it the first time. Headphones keep the song out of what you send.
- **Next to each name**, a microphone shows whether that person may speak, has theirs on, and is speaking now (it lights up green).
- **The host decides who speaks**: **Mute** next to a name silences that person for everyone and turns their microphone off; **Let speak** lets them talk again (they turn their microphone back on themselves).
- **Voices aren't part of the song**: they play apart from Sin's sound, so they're never in a recording or an export.

Each person's voice goes straight to everyone else, like the rest of the session, and every page plays a voice only while the host's list, which the host signs, says that person may speak. So muting someone works on every page that listens, even if their page keeps sending. Voice suits the small groups sessions are made for: each person's voice is sent to each of the others, about 30 to 50 kbit/s each.

Agents can join too. On a guest's page, every harness operation that changes the song goes to the host and answers once the host has applied it. The `session.*` operations start, join and leave sessions; `session.start` takes `voice` and `speak`, `session.mic` turns this page's microphone on or off, and `session.speak` lets the host mute or unmute someone.

### How it's kept safe

The edit link holds a **write key** that the host makes when it starts the session. A guest never sends the key: every change it sends is a JWT (HS256) signed with it, and the host applies only changes it can check against the key, each once. The listen link has no key, so there's nothing to sign with, whatever a guest's page claims. A signed change is good for five minutes, once, even across a reload of the host page. Once a guest has joined, the key leaves the address bar (it's kept for that tab only, so a reload still works), so sharing your screen doesn't give it away. Both links also hold the **host's public key**, and the host signs every message it sends, for the one guest it's for, numbered so it can't be replayed: guests can send each other anything, but nobody can pose as the host or feed anyone a song.

Whatever a song holds, from a file or from someone in a session, is checked before it's drawn: colors must be colors and note ids plain ids, so a song can't run code in anyone's page. The host checks what guests send it (selections, playback, names), sends media only if the song uses it, and answers each guest's requests for the whole song at most every 2 seconds. Trystero is kept in `lib/vendor/`, so no code is loaded from elsewhere. Guests connect to each other through public signaling relays, and from then on talk to the host directly (WebRTC, through [Trystero](https://github.com/dmotz/trystero) 0.24.0). The relays only see encrypted offers.

**Anyone with the edit link can edit, and anyone with either link can listen.** Share them like you would a password. Make a new edit link to shut out editors, and end the session to shut it for everyone.

### How it works

Sin keeps every change as operations (`lib/ops.js`): what was added and removed, by id, how far notes moved (in ticks, in semitones or in steps of the key) and which values were set. Undo and redo don't go back to a saved copy of the song: they work out new operations against the song as it is now. Playback messages carry the tick and the moment it's heard on the host's clock, which each guest measures against its own, and they're signed like changes. A tried chord goes as one message with its stretch and the Chords panel's settings, so every page plays the same notes. A guest doesn't change its song itself. Its changes, undos and agent operations are sent to the host as commands, and are shown on the guest's screen until the host's next update confirms them. After any change to the song, whoever made it, the host sends every guest what changed, along with the commands that were in it.

## Keyboard shortcuts

On a Mac, use Cmd for Ctrl.

| Key | Action | Key | Action |
|---|---|---|---|
| Space | Play or pause | Ctrl+Z | Undo |
| Home | Back to start | Ctrl+Shift+Z, Ctrl+Y | Redo |
| 1 / 2 / 3 | Select / draw / erase | Ctrl+C / X / V | Copy / cut / paste |
| ← → | Nudge in time | Ctrl+D | Duplicate |
| Ctrl+↑ ↓ | Transpose a step | Ctrl+G | Make a pattern |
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
- **Live sessions need the host's page open.** When the host closes it, guests wait for it to come back.
- **Microphone and MIDI recording** haven't been tested on real hardware yet.
- **Tempo and key** apply to the whole song.

## Find your way around the code

| Path | What's there |
|---|---|
| `pages/app.html` | The app's page |
| `pages/index.html`, `components/TourPlayer.html` | The landing page, and the frame each tour plays in |
| `controllers/App.js` | Editing, playback, recording and everything on screen |
| `controllers/Landing.js` | The landing page: one tour plays at a time |
| `lib/tour/` | The tour's eight parts, and the player for `app.html?tour=…` (parts 0 to 6). `docs/tour/` plays parts 0, 5, 6 and 7 over the bridge instead; Part 7 sings, so it plays only there |
| `lib/encode.js` | WAV, MP3 and OGG export (MP3 and OGG through `lib/vendor/wasm-media-encoders`, WebAssembly builds of LAME and libvorbis) |
| `lib/zip.js` | The ZIP writer for exporting sections |
| `lib/patterns.js` | Linked patterns and variations |
| `lib/music.js` | Scales, chords and arpeggios |
| `lib/harmony.js` | Hearing chords in a song, and naming them |
| `lib/follow.js`, `lib/counterpoint-worker.js` | Counterpoint that follows its melody, written in the background |
| `lib/counterpoint.js` | The counterpoint rules: writing lines, and checking them |
| `lib/nextchord.js` | Ideas for the next chord, voice leading, and the circle of fifths |
| `lib/score.js` | The written score: spelling, rhythm, voices and drawing (symbols from `lib/vendor/bravura`) |
| `lib/engine.js` | Synth, drums, mixer and effects |
| `lib/eq.js` | Track EQs: bands, the 20 built-in presets, and which preset a track plays |
| `lib/sing.js`, `lib/sung.js`, `lib/g2p.js` | Singing: a voice track's phrases, the page's end of singing them, and words as phonemes |
| `bin/singer.mjs`, `bin/sing-host.mjs`, `bin/sing-install.mjs`, `bin/sing-base.mjs` | The singer, how the bridge runs it, what it downloads the first time, and what it sang before any RVC voice |
| `bin/voices.mjs`, `bin/rvc.mjs`, `bin/rvc/`, `bin/yaml.mjs` | The voices Sin knows of and installing them, RVC voices converted to ONNX (and the templates for it), and voicebanks' YAML |
| `lib/soundfont.js` | SF2 and SF3 loading and playback |
| `lib/song.js` | Song format and the demo song |
| `lib/media.js` | Audio and video files |
| `bin/start.mjs` | `npm start`: serves Sin and starts the bridge |
| `lib/harness.js`, `lib/bridge.js`, `bin/` | The harness bridge |
| `lib/ops.js` | Changes as operations: undo and redo, and what goes between the pages of a live session |
| `lib/session.js` | Live sessions: links, keys, and talking to the host |
| `soundfonts/` | The included SoundFonts and their licenses |

Changing Sin's own code with an agent? Have it read [AGENTS.md](AGENTS.md) first. Sin is built with [Webfoundry](https://www.webfoundry.app), and AGENTS.md covers its page format, though you don't need Webfoundry to run Sin.

## License

Sin is proprietary: © 2026 Vessel Software, all rights reserved. You may run it, and change your own copy, for your own use, but not distribute it or host it for others. The music you make with it is yours. See [LICENSE](LICENSE) for the terms, and the credits below for the parts under their own licenses.

## Credits

- **[Webfoundry](https://www.webfoundry.app)** by Vessel Software, the visual editor Sin is built with. The editor is proprietary; its runtime, included here, is under the ISC license ([license](webfoundry/LICENSE))
- **[Bravura](https://github.com/steinbergmedia/bravura)** by Steinberg, for the music symbols in the score ([license](lib/vendor/bravura/LICENSE))
- **[wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders)** by arseneyr, for MP3 and Ogg export ([license](lib/vendor/wasm-media-encoders/LICENSE)), built from [LAME](https://lame.sourceforge.io) ([LGPL](lib/vendor/wasm-media-encoders/LICENSE-lame.txt)), [libogg](https://xiph.org/ogg/) ([BSD](lib/vendor/wasm-media-encoders/LICENSE-libogg.txt)) and [libvorbis](https://xiph.org/vorbis/) ([BSD](lib/vendor/wasm-media-encoders/LICENSE-libvorbis.txt))
- **[CHiAKi](https://chiaki.ch/en/character/chiaki)**, the singing voice, a free DiffSinger voicebank by Suzukaze Chiaki, downloaded by each bridge from [its own page](https://huggingface.co/chiakic/chiaki-diffsinger) (its vocoder is Apache-2.0)
- **[DiffSinger](https://github.com/openvpi/DiffSinger)** by OpenVPI, the singing synthesis CHiAKi is made for, run with **[ONNX Runtime](https://onnxruntime.ai)** (MIT)
- **[ContentVec](https://github.com/auspicious3000/contentvec)** by Kaizhi Qian and others (MIT), for singing through RVC voices, in [an ONNX build](https://huggingface.co/Yasuo414/ContentVec-ONNX)
- **[misaki](https://github.com/hexgrad/misaki)** by hexgrad, for its English pronouncing dictionaries (Apache-2.0)
- **[RVC](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI)** by the RVC-Project (MIT), whose network `bin/rvc/`'s templates are made from (its license: `bin/rvc/LICENSE-RVC`)
- The voices in the catalog (`bin/voices.mjs`) belong to their makers, and are downloaded by each bridge from their own pages: Hoshino Hanami and LEONA by LotteV / Team L❤VE, Qixuan by OpenVPI and Yan Qixuan, Canary by JAE VOCAL PROJECT and tigermeat, SPORE by Knoxstation, Nishiren Gard by Gardanana, Tsukuyomi-chan by Rei Yumesaki, 爽やかな青年 by 松風 and mossan-hoshi, 式大元 by its official shop, and Amitaro's voices by Amitaro
- **[GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS)** by S. Christian Collins ([license](soundfonts/generaluser-LICENSE.txt))
- **[MuseScore General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/)**, adapted by S. Christian Collins from Michael Cowgill's mono version of FluidR3 by Frank Wen ([license](soundfonts/musescore-LICENSE.md))
