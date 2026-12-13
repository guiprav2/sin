// The tip every tour points with. t is what the tour runs on: { sin, wait, fast } (see index.js).

// Long enough to find the tip, read it unhurried and look at what it points at.
export let reading = text => Math.max(4, 1.8 + text.split(/\s+/).length / 2.6);

// Points at something, leaves time to read, then does what the tip says while it's still up. after: seconds to watch or listen.
export let tipper = (t, said = () => {}) => async (target, title, text, { side = 'auto', act, after = 1, music = false } = {}) => {
  if (!t.fast) {
    said(title);
    await t.sin('ui.tip', { id: 1, target, title, text, side }).catch(err => console.warn(`No tip: ${err.message.slice(0, 160)}`));
    await t.wait(reading(title + ' ' + text), { step: true });
  }
  if (act) await act();
  await t.wait(after, { music });
  if (!t.fast) await t.sin('ui.untip', { id: 1 });
  await t.wait(0.5);
};
