// The seven parts of the tour. Each file's default export takes what the tour runs on and returns its scenes, [name, async
// function] pairs. It runs on { sin, batch, tip, wait, fast }: sin(op, args) is a harness operation, batch(...[op, args]) makes
// several one undo step, wait(secs, { music }) keeps time, and fast is true while catching up, when nothing plays or waits.
// player.js runs them in the page; docs/tour/player.mjs runs them over the bridge.
export let TITLES = ['Sin at a glance', 'Meet Sin', 'Chords and the synth', 'A melody and its variations', 'The agent joins in', 'The score and the next chord', 'One bar becomes a whole song'];
let files = [() => import('./part0.js'), () => import('./part1.js'), () => import('./part2.js'), () => import('./part3.js'), () => import('./part4.js'), () => import('./part5.js'), () => import('./part6.js')];
export let load = async part => (await files[part]()).default;
