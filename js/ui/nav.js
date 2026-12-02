// In-app navigation that keeps Android's back gesture sensible: forward steps push an
// entry marked inApp, and "Terug" pops it, so the system back from home leaves the app.
// Opened directly on a game or settings URL (no in-app entry): replace with home instead.

// pushState does not fire hashchange, so dispatch one to run the router (js/app.js).
export function navigate(target, hist = globalThis.history, win = globalThis,
  makeEvent = (type) => new HashChangeEvent(type)) {
  hist.pushState({ inApp: true }, '', target);
  win.dispatchEvent(makeEvent('hashchange'));
}

export function goBack(hist = globalThis.history, loc = globalThis.location) {
  if (hist.state && hist.state.inApp) hist.back();
  else loc.replace('#/');
}
