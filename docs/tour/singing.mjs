#!/usr/bin/env node
// Tour part 7: songs that sing. Plays itself in the open Sin page, over the bridge (npm start). It needs CHiAKi, Hoshino
// Hanami and Tsukuyomi-chan's RVC voices 1 and soft installed (Voices), and sings what isn't sung yet as it goes.
//
//   node docs/tour/singing.mjs [--speed 1] [--from <scene>] [--step] [--keep]   (see player.mjs)
import { play } from './player.mjs';

await play(7);
