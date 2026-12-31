// Settings → google: one view per state, the obvious fix first. readKeyInput is pure and tested.
import { fetchCalendar, describeCalendarError, addressProblem } from './calendar.js';
import { extractKeyFromUrl, isValidKey, SETUP_PREFIX, KEY_PREFIX } from './devicesetup.js';
import { esc, clockAt } from './render.js';
import { card, cardTitle, live, note, sayLine, sw, fold, say, copyText, copyFile, isAndroid, isPhone, separateBrowser } from './settings-base.js';
import { offerSetupLink, widgetLinkHTML } from './setupui.js';

export const BLANK_KEY = '__PASTE_SECRET_HERE__';

/**
 * What was pasted into the key field: the bare key, the script's SECRET line, a whole script, a url with ?key= on it,
 * a setup link or a key link. Returns {type: 'key', key, url?} | {type: 'setup' | 'link', hash} | {type: 'blank' | 'bad' | 'empty'}. Pure.
 */
export function readKeyInput(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return { type: 'empty' };
  for (const [type, prefix] of [['setup', SETUP_PREFIX], ['link', KEY_PREFIX]]) {
    const at = raw.indexOf(prefix);
    if (at >= 0) return { type, hash: raw.slice(at).split(/\s/)[0] };
  }
  const asKey = (key, url) => (key === BLANK_KEY ? { type: 'blank' } : isValidKey(key) ? { type: 'key', key, ...(url ? { url } : {}) } : { type: 'bad' });
  const line = /\bSECRET\s*=\s*['"`‘’“”]([^'"`‘’“”]*)['"`‘’“”]/.exec(raw);
  if (line) return asKey(line[1].trim());
  const link = extractKeyFromUrl(raw);
  if (link.found) return asKey(link.key, link.url);
  return asKey(raw.replace(/^['"`‘’“”]+|['"`‘’“”;]+$/g, ''));
}

/** The line shown when saving a key did not work; nothing is changed then. */
export function keyFailure(err) {
  if (err && err.kind === 'unauthorized') return "that key doesn't match either. nothing changed.";
  if (err && (err.kind === 'timeout' || err.kind === 'network')) return "couldn't reach google, so nothing changed. try again in a minute.";
  return `${describeCalendarError(err)} nothing changed.`;
}

/** Which view to show, from the app's issues. */
export function googleState(settings, status = {}) {
  if (!settings.calendar || !settings.calendar.url) return 'none';
  const has = (id) => (status.issues || []).some((i) => i.id === id);
  const found = ['key', 'link', 'script', 'slow', 'update'].find((x) => has(`cal-${x}`));
  // never "connected" when the last try failed and there is nothing to show, whether or not it is listed yet
  const cal = status.calendar || {};
  return found || (cal.error && !cal.fetchedAt ? 'slow' : 'ok');
}

const events = (n) => `${n} event${n === 1 ? '' : 's'}`;
/** A test that worked outranks the app's older error until the app has fetched again. */
const stateOf = (c) => {
  const fixed = c.memo.fixed;
  const at = c.st.calendar && c.st.calendar.fetchedAt;
  if (c.memo.setup) return 'none';
  const g = googleState(c.s, c.st);
  const stale = ['key', 'link', 'script', 'slow'].includes(g) && fixed && fixed.secret === c.s.calendar.secret && fixed.url === c.s.calendar.url && !(at > fixed.at);
  return stale ? 'ok' : g;
};

const copyButtons = '<div class="acts"><button type="button" class="btn" data-act="copy-script">copy script</button><button type="button" class="btn" data-act="copy-manifest">copy manifest</button></div>';
const STEPS = `<ol class="steps">
  <li>open <a href="https://script.google.com/home" target="_blank" rel="noopener">script.google.com</a> and start a new project.</li>
  <li>replace the sample code with the script. your key is already in it.</li>
  <li>in project settings, show the manifest file, then paste the manifest over appsscript.json.</li>
  <li>deploy, new deployment, web app. execute as me, access anyone. approve the read-only permissions.</li>
  <li>copy the web app url (it ends in /exec) and paste it here.</li></ol>`;
const UPDATE_STEPS = `<ol class="steps">
  <li>paste the new script and manifest over the old ones.</li>
  <li>deploy, manage deployments, then the pencil.</li>
  <li>choose new version and deploy. the url stays the same.</li></ol>`;
const urlField = (url) => `<label class="lbl" for="g-url">web app url</label>
  <input type="url" id="g-url" data-k="url" inputmode="url" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(url)}">`;

function connectedLine(c) {
  const cal = c.st.calendar || {};
  const at = cal.fetchedAt;
  return at ? `connected · ${events(cal.count || 0)} · ${clockAt(at, cal.offset || 0)}` : 'connected · checking…';
}

const openScript = '<a class="btn" href="https://script.google.com/home" target="_blank" rel="noopener">open script</a>';
const fromDevice = (phone) => `<p class="way">${phone
  ? "<b>from a device that shows your calendar.</b> there, open settings, other devices, show qr code, and point this phone's camera at it."
  : '<b>from a device that shows your calendar.</b> there, open settings, other devices, copy setup link, and paste it here.'}</p>`;

/** `said` is a line to start the feedback with. */
function keyCard(said = '') {
  const phone = isPhone();
  return card(`${cardTitle('fix the key')}
      <p>the key on this ${phone ? 'phone' : 'computer'} isn't the one in your google script.</p>
      ${fromDevice(phone)}
      <p class="way">${phone
    ? '<b>from your script.</b> on a computer, open the script, find the line that starts with const SECRET, and copy the text between the quotes. paste it here.'
    : '<b>from your script.</b> open it, find the line that starts with const SECRET, and copy the text between the quotes. paste it here.'}</p>
      <label class="lbl" for="g-newkey">key from your script</label>
      <input type="text" id="g-newkey" data-k="newkey" placeholder="paste the key" autocomplete="off" spellcheck="false" autocapitalize="off">
      <div class="acts"><button type="button" class="btn btn-accent" data-act="fix-key" data-k="fix-key">save and test</button>${openScript}</div>
      <p class="note say" role="status" data-say="fix">${said}</p>`);
}

/** The saved address doesn't lead to the script. */
function linkCard(c) {
  const phone = isPhone();
  const cal = c.st.calendar || {};
  return card(`${cardTitle('fix the link')}
      <p>${esc(cal.error || '')}</p>
      ${fromDevice(phone)}
      <p class="way">${phone
    ? '<b>from your script.</b> on a computer, open the script, choose deploy, manage deployments, and copy the web app url. it ends in /exec. paste it here.'
    : '<b>from your script.</b> open it, choose deploy, manage deployments, and copy the web app url. it ends in /exec. paste it here.'}</p>
      <label class="lbl" for="g-newurl">web app url</label>
      <input type="url" id="g-newurl" data-k="newurl" inputmode="url" autocomplete="off" spellcheck="false" autocapitalize="off">
      <div class="acts"><button type="button" class="btn btn-accent" data-act="fix-url" data-k="fix-url">save and test</button>${openScript}</div>${sayLine('link')}
      ${cal.kind === 'page' ? `<p><a class="text-btn" data-k="see-google" href="${esc(c.s.calendar.url)}" target="_blank" rel="noopener noreferrer">see what google says</a></p>${note('a working link says unauthorized there.')}` : ''}`);
}

/** A key from a link: tested at once when there is an address for it, and saved only together with one that works. */
function connectCard(c) {
  const j = c.memo.join;
  const title = cardTitle('connect google');
  if (j.busy) return card(`${title}<p class="note say" role="status">checking with google. this can take a minute.</p>`);
  const separate = separateBrowser((globalThis.navigator && navigator.userAgent) || '', !!c.st.installed);
  return card(`${title}<p role="status">${esc(j.failed || 'your key is ready. one thing left: the web app url of your google script.')}</p>
      ${isPhone() ? note('this is easier on a computer. open the same link there, then scan its qr code with this phone.') : ''}
      <ol class="steps"><li>open your script and choose deploy, manage deployments.</li><li>under web app, copy the url. it ends in /exec.</li><li>paste it here and tap connect.</li></ol>
      <label class="lbl" for="g-join">web app url</label>
      <input type="url" id="g-join" data-k="join-url" inputmode="url" autocomplete="off" spellcheck="false" autocapitalize="off" value="${esc(j.failed ? j.url : '')}">
      <div class="acts"><button type="button" class="btn btn-accent" data-act="join" data-k="join">connect</button>${openScript}</div>${sayLine('join')}
      ${separate ? `${note("this isn't the app you installed. to connect that one, copy this link, open the app, go to settings, google, and paste it.")}
      <div class="acts"><button type="button" class="btn" data-act="copy-join" data-k="copy-join">copy link</button></div>${sayLine('join-copy')}` : ''}`);
}

function topCard(c) {
  if (c.memo.join) return connectCard(c);
  const works = c.memo.addressOk; // a new address answered, but refused the key
  if (works && works.url === c.s.calendar.url && works.secret === c.s.calendar.secret) return keyCard('that address works. now the key.');
  const state = stateOf(c);
  if (state === 'none') {
    // the url as it was when this opened: saving what is typed must not repaint the card under the person's finger
    const url = (c.memo.url ??= c.s.calendar.url || '');
    return card(`<p>see your day, your trips and each day's plans from your google calendar.</p>
      <p><a class="text-btn" href="#settings/devices" data-k="to-devices">already set up on another device?</a></p>
      ${STEPS}${copyButtons}${sayLine('copy')}${urlField(url)}
      <div class="acts"><button type="button" class="btn btn-accent" data-act="save-test" data-k="save-test">save and test</button></div>${sayLine('url')}`);
  }
  if (state === 'key') return keyCard();
  if (state === 'link') return linkCard(c);
  if (state === 'script') {
    return card(`${cardTitle('your script ran into an error')}<p>${esc((c.st.calendar && c.st.calendar.error) || '')}</p>${note('updating the script usually fixes it.')}
      ${UPDATE_STEPS}${copyButtons}${sayLine('copy')}
      <div class="acts"><button type="button" class="btn btn-accent" data-act="retry" data-k="retry">try again</button></div>${sayLine('retry')}`);
  }
  if (state === 'slow') {
    const why = (c.st.calendar && c.st.calendar.error) || "google isn't answering.";
    return card(`<p>${esc(why)}</p>${note('check that the web app url under connection details ends in /exec, and that who has access is anyone.')}
      <div class="acts"><button type="button" class="btn btn-accent" data-act="retry" data-k="retry">try again</button></div>${sayLine('retry')}`);
  }
  if (state === 'update') {
    return card(`${cardTitle('update your script')}${UPDATE_STEPS}${copyButtons}${sayLine('copy')}`);
  }
  const fixed = c.memo.fixed;
  if (!fixed) return card(`<p>${esc(connectedLine(c))}</p>`);
  const next = isAndroid() ? widgetLinkHTML(c, 'update the widget too')
    : isPhone() ? '' : '<a class="btn" href="#settings/devices" data-k="to-phone">connect your phone too</a>';
  return card(`<p role="status">your calendar is back · ${events(fixed.count)}</p>${next ? `<div class="acts">${next}</div>` : ''}`);
}

function switches(c) {
  if (!c.s.calendar.url) return '';
  const issue = (id) => (c.st.issues || []).find((i) => i.id === id);
  const x = c.st.bridgeExtras || {};
  const br = x.briefing;
  const rundown = issue('rundown') ? issue('rundown').text
    : br && !br.ok && br.error === 'too_big' ? 'the rundown file is too big to read.'
      : br && !br.ok && br.error === 'bad_json' ? "the rundown file can't be read." : '';
  const under = (t) => (t ? `<p class="note under">${esc(t)}</p>` : '');
  const s = c.s.show;
  return card(`${sw('data-show="inbox"', s.inbox !== false, 'waiting on you, from gmail')}${under(issue('gmail') && issue('gmail').text)}
    ${sw('data-show="leaveBy"', s.leaveBy !== false, 'leave-by times')}
    ${sw('data-show="rundown"', s.rundown !== false, 'the rundown')}${under(s.rundown !== false ? rundown : '')}
    ${sw('data-show="birthdays"', s.birthdays !== false, 'birthdays')}${under(issue('birthdays') && issue('birthdays').text)}`, 'list');
}

/** Url, key and script steps, out of the way once there is a url. */
function details(c) {
  if (!c.s.calendar.url || stateOf(c) === 'none') return '';
  return card(fold('details', 'connection details', `${urlField(c.s.calendar.url)}
    <label class="lbl" for="g-key">key</label>
    <input type="password" id="g-key" data-k="key" autocomplete="off" spellcheck="false" autocapitalize="off" value="${esc(c.s.calendar.secret || '')}">
    <div class="acts"><button type="button" class="btn" data-act="show-key" data-k="show-key" aria-controls="g-key">show</button><button type="button" class="btn" data-act="copy-key" data-k="copy-key">copy</button><button type="button" class="btn" data-act="test" data-k="test">test</button></div>${sayLine('details')}
    ${fold('script', 'set up or update the script', `${STEPS}${note('updating? after pasting, use deploy, manage deployments, the pencil, new version.')}${copyButtons}${sayLine('copy2')}`, c.memo.open)}
    ${note('anyone with both the url and the key can read what the script returns: your events, email senders and subjects, and oura scores. keep them private.')}`, c.memo.open), 'list');
}

export const google = {
  title: 'google',
  html: () => `${live('top')}${live('switches')}${live('details')}`,
  live: { top: topCard, switches, details },

  change(e, c) {
    const t = e.target;
    if (takeLink(c, t)) return undefined;
    if (t.id === 'g-url') {
      // while first setting up, the steps stay on screen until "save and test"
      if (stateOf(c) === 'none') c.memo.setup = true;
      saveUrl(c, t);
    } else if (t.id === 'g-key') {
      const key = t.value.trim();
      if (!isValidKey(key)) return say(c.root, 'details', 'the key needs 16 or more letters, numbers, - or _.', true);
      const s = c.api.getSettings();
      if (s.calendar.secret !== key) { s.calendar.secret = key; c.api.save(s, 'calendar'); }
      say(c.root, 'details', 'key saved. copy script now includes it.');
    }
    return undefined;
  },
  paste(e, c) {
    const t = e.target;
    // a link is used as soon as it lands; a url with ?key= on it: the key moves to its own place
    if (FIELD_LINE[t.id]) setTimeout(() => { if (!takeLink(c, t) && t.id === 'g-url' && extractKeyFromUrl(t.value).found) { if (stateOf(c) === 'none') c.memo.setup = true; saveUrl(c, t); } }, 0);
  },
  keydown(e, c) {
    if (e.key !== 'Enter') return;
    const act = { 'g-newkey': 'fix-key', 'g-newurl': 'fix-url', 'g-join': 'join', 'g-url': stateOf(c) === 'none' ? 'save-test' : '' }[e.target.id];
    if (!act) return;
    e.preventDefault();
    this.click(c.root.querySelector(`[data-act="${act}"]`), c);
  },
  /** A key from a link, and the url if the link had one; else this device's own, when nothing is wrong with it. */
  connect(c, { key, url = '' }) {
    const own = c.s.calendar.url;
    c.memo.join = { key, url: url || (own && !addressProblem(own) ? own : '') };
    c.repaint(true);
    return c.memo.join.url ? join(c, c.memo.join.url) : undefined;
  },
  async click(b, c) {
    const act = b.dataset.act;
    const s = c.api.getSettings();
    if (act === 'copy-script' || act === 'copy-manifest') {
      const name = b.closest('[data-fold-body="script"]') ? 'copy2' : 'copy';
      await copyFile(act === 'copy-script' ? 'script' : 'manifest', { root: c.root, name, near: b.parentElement, secret: s.calendar.secret });
    } else if (act === 'show-key') {
      const k = c.root.querySelector('#g-key');
      const show = k.type === 'password';
      k.type = show ? 'text' : 'password'; b.textContent = show ? 'hide' : 'show';
    } else if (act === 'copy-key') {
      await copyText(s.calendar.secret, { root: c.root, name: 'details', near: b.parentElement, ok: 'key copied.' });
    } else if (act === 'save-test' || act === 'test') {
      await test(c, b, act === 'test' ? 'details' : 'url');
    } else if (act === 'fix-key') {
      await fixKey(c, b);
    } else if (act === 'fix-url') {
      await fixUrl(c, b);
    } else if (act === 'join') {
      const field = c.root.querySelector('#g-join');
      if (takeLink(c, field)) return;
      const found = extractKeyFromUrl(field.value);
      if (!/^https:\/\//.test(found.url)) { say(c.root, 'join', NEED_URL, true); return; }
      if (found.found && isValidKey(found.key)) c.memo.join.key = found.key;
      await join(c, found.url);
    } else if (act === 'copy-join') {
      await copyText(`${location.origin}${location.pathname}${KEY_PREFIX}${c.memo.join.key}`, { root: c.root, name: 'join-copy', near: b.parentElement, ok: 'copied. now open your home life app.' });
    } else if (act === 'retry') {
      await test(c, b, 'retry');
    }
  },
};

const NEED_URL = 'paste the web app url first. it starts with https:// and ends in /exec.';
/** The feedback line of each field a link may be pasted into. */
const FIELD_LINE = { 'g-url': 'url', 'g-key': 'details', 'g-newkey': 'fix', 'g-newurl': 'link', 'g-join': 'join' };

/** A setup or key link in any field is used, never saved as a url or key. */
function takeLink(c, field) {
  if (!field || !FIELD_LINE[field.id]) return false;
  if (!field.value.includes(SETUP_PREFIX) && !field.value.includes(KEY_PREFIX)) return false;
  const line = field.closest('[data-live="details"]') ? 'details' : FIELD_LINE[field.id];
  const r = offerSetupLink(field.value);
  if (r.ok) field.value = field.id === 'g-url' ? c.s.calendar.url || '' : field.id === 'g-key' ? c.s.calendar.secret || '' : '';
  say(c.root, line, r.ok ? '' : r.error, !r.ok);
  return true;
}

/** Saves what is in the url field; a key on the link moves into the settings and only the bare url is kept. */
function saveUrl(c, field) {
  if (takeLink(c, field)) return false;
  const found = extractKeyFromUrl(field.value);
  const s = c.api.getSettings();
  const line = field.closest('[data-live="details"]') ? 'details' : 'url';
  if (found.found) {
    if (!isValidKey(found.key)) { say(c.root, line, "the key on that link looks wrong.", true); return false; }
    field.value = found.url;
    s.calendar.secret = found.key;
    say(c.root, line, 'key saved from the link.');
  }
  s.calendar.url = field.value.trim();
  c.api.save(s, 'calendar');
  return true;
}

async function test(c, button, line) {
  const field = c.root.querySelector('#g-url');
  if (takeLink(c, field)) return;
  if (field && extractKeyFromUrl(field.value).found && !saveUrl(c, field)) return;
  const url = field ? field.value.trim() : c.api.getSettings().calendar.url;
  if (!/^https:\/\//.test(url)) { say(c.root, line, NEED_URL, true); return; }
  say(c.root, line, 'testing. the first time can take a minute.');
  button.disabled = true;
  const secret = c.api.getSettings().calendar.secret;
  let res; let error;
  try { res = await fetchCalendar(url, secret); } catch (e) { error = e; }
  button.disabled = false;
  const s = c.api.getSettings();
  s.calendar.url = url;
  if (res) c.memo.join = null;
  if (res) c.memo.fixed = line === 'details' ? null : { url, secret, count: res.events.length, at: res.fetchedAt };
  // a wrong key is worth showing the fix for; any other failure keeps the steps on screen
  if (res || (error && error.kind === 'unauthorized')) c.memo.setup = false;
  else if (line === 'url') c.memo.setup = true;
  c.api.save(s, 'calendar');
  c.repaint(true);
  if (error) say(c.root, line, describeCalendarError(error), true);
  else say(c.root, line, `found ${events(res.events.length)}.`);
}

async function fixKey(c, button) {
  const field = c.root.querySelector('#g-newkey');
  const read = readKeyInput(field.value);
  if (read.type === 'setup' || read.type === 'link') {
    const r = offerSetupLink(read.hash);
    if (!r.ok) say(c.root, 'fix', r.error, true);
    else { field.value = ''; say(c.root, 'fix', ''); }
    return;
  }
  if (read.type !== 'key') {
    say(c.root, 'fix', read.type === 'blank' ? "that's the blank copy from this app. open the script you deployed and copy its key."
      : read.type === 'empty' ? 'paste the key first.' : "that doesn't look like a key. copy only the text between the quotes.", true);
    return;
  }
  const url = read.url || c.api.getSettings().calendar.url;
  say(c.root, 'fix', 'testing. this can take a minute.');
  button.disabled = true;
  try {
    const res = await fetchCalendar(url, read.key);
    const s = c.api.getSettings();
    s.calendar.url = url; s.calendar.secret = read.key;
    c.memo.fixed = { url, secret: read.key, count: res.events.length, at: res.fetchedAt };
    field.value = ''; field.blur();
    c.memo.addressOk = null;
    c.api.save(s, 'calendar');
    c.repaint(true);
    c.focusTitle();
  } catch (e) {
    button.disabled = false;
    say(c.root, 'fix', keyFailure(e), true);
  }
}

/** Keep a url and key google has just accepted, and say the calendar is back. `memo` is the section's when the test began. */
function connected(c, memo, url, key, res) {
  memo.fixed = { url, secret: key, count: res.events.length, at: res.fetchedAt };
  memo.join = null; memo.addressOk = null;
  const s = c.api.getSettings();
  s.calendar.url = url; s.calendar.secret = key;
  c.api.save(s, 'calendar');
  c.repaint(true);
  if (memo === c.memo) c.focusTitle();
}

async function join(c, url) {
  const memo = c.memo;
  const j = memo.join;
  j.url = url; j.busy = true;
  c.repaint(true);
  let res; let error;
  try { res = await fetchCalendar(url, j.key); } catch (e) { error = e; }
  if (memo.join !== j) return; // a newer link took over
  if (res) { connected(c, memo, url, j.key, res); return; }
  j.busy = false;
  j.failed = error.kind === 'unauthorized' ? "that key doesn't match the script at this address. nothing changed." : `${describeCalendarError(error)} nothing changed.`;
  c.repaint(true);
}

/** A new address for a dead one, tried with this device's key. */
async function fixUrl(c, button) {
  const field = c.root.querySelector('#g-newurl');
  if (takeLink(c, field)) return;
  const found = extractKeyFromUrl(field.value);
  const { url } = found;
  if (!/^https:\/\//.test(url)) { say(c.root, 'link', NEED_URL, true); return; }
  const key = found.found && isValidKey(found.key) ? found.key : c.api.getSettings().calendar.secret;
  say(c.root, 'link', 'testing. the first time can take a minute.');
  button.disabled = true;
  const memo = c.memo;
  try {
    connected(c, memo, url, key, await fetchCalendar(url, key));
  } catch (e) {
    button.disabled = false;
    if (e.kind !== 'unauthorized') { say(c.root, 'link', `${describeCalendarError(e)} nothing changed.`, true); return; }
    // the address is right: keep it and ask for the key
    const s = c.api.getSettings();
    s.calendar.url = url; s.calendar.secret = key;
    memo.addressOk = { url, secret: key };
    c.api.save(s, 'calendar');
    c.repaint(true);
  }
}
