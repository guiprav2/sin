#!/usr/bin/env node
// Tour part 0: Sin at a glance, in 90 seconds. Plays itself in the open Sin page, over the bridge (npm start).
//
//   node docs/tour/at-a-glance.mjs [--keep]   (see player.mjs; the music sets the pace, so the other options don't apply)
import { play } from './player.mjs';

await play(0);
