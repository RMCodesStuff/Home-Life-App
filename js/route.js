// The three pages live in the address: none = today, #week, #settings, #settings/<section>. #setup=, #plan= and #key= are
// not routes (their handlers take them). The history is kept as a ladder (today, then week or settings, then a section) so the
// phone's back button goes section, menu, today, and then leaves the app.

const TODAY = { page: 'today', section: '' };
const IMPORT = /^#(setup|plan|key)=/;

export function parseRoute(hash) {
  const h = String(hash || '');
  if (h === '#week') return { page: 'week', section: '' };
  const m = /^#settings(?:\/([a-z-]*))?$/.exec(h);
  return m ? { page: 'settings', section: m[1] || '' } : { ...TODAY };
}

export function routeHash({ page, section = '' } = {}) {
  if (page === 'week') return '#week';
  if (page === 'settings') return section ? `#settings/${section}` : '#settings';
  return '';
}

/** The addresses from today down to this route; its length - 1 is the route's depth. */
export function ladder(route) {
  if (route.page === 'week') return ['', '#week'];
  if (route.page !== 'settings') return [''];
  return route.section ? ['', '#settings', routeHash(route)] : ['', '#settings'];
}

/**
 * What to do to the history to stand on `to`, given where it is now ({depth, hash}). Going up walks back (then asks again,
 * since the entry landed on may hold another address); the same depth replaces; going deeper pushes every level.
 */
export function historySteps(at, to) {
  const rungs = ladder(to);
  const depth = rungs.length - 1;
  if (at.depth > depth) return { back: at.depth - depth, replace: null, push: [] };
  return { back: 0, replace: rungs[at.depth] === at.hash ? null : rungs[at.depth], push: rungs.slice(at.depth + 1) };
}

let current = { ...TODAY };
let at = { depth: 0, hash: '' };
let walking = false; // a history.go() is on its way
let onChange = () => {};

export const currentRoute = () => current;

const url = (hash) => `${location.pathname}${location.search}${hash}`;

function sync() {
  if (walking) return;
  const s = historySteps(at, current);
  if (s.back) { walking = true; history.go(-s.back); return; }
  if (s.replace != null) { history.replaceState({ hl: at.depth }, '', url(s.replace)); at = { ...at, hash: s.replace }; }
  for (const hash of s.push) { at = { depth: at.depth + 1, hash }; history.pushState({ hl: at.depth }, '', url(hash)); }
}

function show(route, back) {
  const from = current;
  current = route;
  onChange(route, { from, back });
}

/** Switches the page at once; the history follows. `back`: this is a step back, so the page keeps its scroll position. */
export function go(page, section = '', { back = false } = {}) {
  const to = parseRoute(routeHash({ page, section }));
  if (routeHash(to) !== routeHash(current)) show(to, back);
  sync();
}

export function initRoute(options) {
  onChange = options.onChange;
  try { history.scrollRestoration = 'manual'; } catch { /* ignore */ }
  const first = parseRoute(location.hash);
  const known = history.state && Number.isInteger(history.state.hl);
  at = known ? { depth: history.state.hl, hash: routeHash(first) } : { depth: 0, hash: '' };
  if (!known) history.replaceState({ hl: 0 }, '', url(''));
  current = first;
  sync();
  onChange(current, { from: null, back: false });

  window.addEventListener('popstate', (e) => {
    if (IMPORT.test(location.hash)) return; // handled on hashchange, after the plan or setup handler has read it
    const depth = e.state && Number.isInteger(e.state.hl) ? e.state.hl : ladder(parseRoute(location.hash)).length - 1;
    at = { depth, hash: location.hash };
    if (walking) { walking = false; sync(); return; }
    if (!e.state) history.replaceState({ hl: depth }, '', url(location.hash));
    const to = parseRoute(location.hash);
    if (routeHash(to) !== routeHash(current)) show(to, true);
  });
  // a plan or setup link opened while the app is running: show today, and drop the entry the link added
  window.addEventListener('hashchange', (e) => {
    if (!IMPORT.test(new URL(e.newURL).hash)) return;
    const extra = at.depth + 1;
    at = { depth: extra, hash: '' };
    if (current.page !== 'today') show({ ...TODAY }, false);
    sync();
  });

  // plain links to a page switch without adding their own history entry
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const href = a.getAttribute('href');
    if (IMPORT.test(href)) return;
    e.preventDefault();
    const to = parseRoute(href);
    go(to.page, to.section);
  });
}
