// app.html?tour=<part> (0 to 6) opens Sin as a tour. It's a Sin of its own, so it can run inside a page while the user's song
// is open in another tab: nothing is read from or written to the browser's storage, song files and exports are off, and it
// never connects to the harness bridge. Live sessions are off too, until the user takes over or the tour is done (Player.shareable).
let q = new URLSearchParams(location.search).get('tour');

export let touring = q !== null;
export let part = touring && /^[0-6]$/.test(q) ? +q : null; // null: just a Sin to try, with no tour
export let store = touring ? { getItem: () => null, setItem() {} } : localStorage;
export let OFF = 'Saving, opening and exporting are off in the tour.';
