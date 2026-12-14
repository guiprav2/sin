// The time of day in ms, like Date.now(), but with fractions, so the page and the bridge can agree on when a note is due.
// Date.now() rounds down, so the largest gap seen between the two clocks is the closest. A jump means the clock was set.
let base = -Infinity;
export function wall() {
  let now = performance.now(), gap = Date.now() - now;
  if (gap > base || base - gap > 3) base = gap;
  return base + now;
}
