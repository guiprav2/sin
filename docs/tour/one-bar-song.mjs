#!/usr/bin/env node
// Tour part 6: one bar becomes a whole song. Plays itself in the open Sin page, over the bridge (npm start).
//
//   node docs/tour/one-bar-song.mjs [--speed 1] [--from <scene>] [--step] [--keep]   (see player.mjs)
import { play } from './player.mjs';

await play(6);
