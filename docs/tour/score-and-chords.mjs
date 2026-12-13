#!/usr/bin/env node
// Tour part 5: the live score and the next chord. Plays itself in the open Sin page, over the bridge (npm start).
//
//   node docs/tour/score-and-chords.mjs [--speed 1] [--from <scene>] [--step] [--keep]   (see player.mjs)
import { play } from './player.mjs';

await play(5);
