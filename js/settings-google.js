// Settings → google: one view per state, the obvious fix first. readKeyInput is pure and tested.
import { fetchCalendar, describeCalendarError } from './calendar.js';
import { extractKeyFromUrl, isValidKey, parseKeyHash, SETUP_PREFIX, KEY_PREFIX } from './devicesetup.js';
import { esc, clockAt } from './render.js';
import { card, cardTitle, live, note, sayLine, sw, fold, say, copyText, copyFile, isAndroid, isPhone } from './settings-base.js';
import { offerSetupLink, widgetLinkHTML } from './setupui.js';

export const BLANK_KEY = '__PASTE_SECRET_HERE__';

/**
 * What was pasted into the key field: the bare key, the script's SECRET line, a whole script, a url with ?key= on it,
 * a setup link or a key link. Returns {type: 'key', key, url?} | {type: 'setup', hash} | {type: 'blank' | 'bad' | 'empty'}. Pure.
 */
export function readKeyInput(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return { type: 'empty' };
  const at = raw.indexOf(SETUP_PREFIX);
  if (at >= 0) return { type: 'setup', hash: raw.slice(at).split(/\s/)[0] };
  const asKey = (key, url) => (key === BLANK_KEY ? { type: 'blank' } : isValidKey(key) ? { type: 'key', key, ...(url ? { url } : {}) } : { type: 'bad' });
  const keyAt = raw.indexOf(KEY_PREFIX);
  if (keyAt >= 0) return asKey(parseKeyHash(raw.slice(keyAt)).key);
  const line = /\bSECRET\s*=\s*['"`‘’“”]([^'"`‘’“”]*)['"`‘’“”]/.exec(raw);
  if (line) return asKey(line[1].trim());
  const link = extractKeyFromUrl(raw);
  if (link.found) return asKey(link.key, link.url);
  return asKey(raw.replace(/^['"`‘’“”]+|['"`‘’“”;]+$/g, ''));
}

/** The line shown when saving a key did not work; nothing is changed then. */
export function keyFailure(err, { fromLink = false } = {}) {
  if (err && err.kind === 'unauthorized') return fromLink ? "that key doesn't match your google script. nothing changed." : "that key doesn't match either. nothing changed.";
  if (err && (err.kind === 'timeout' || err.kind === 'network')) return "couldn't reach google, so nothing changed. try again in a minute.";
  return `${describeCalendarError(err)} nothing changed.`;
}

/** Which view to show, from the app's issues. */
export function googleState(settings, status = {}) {
  if (!settings.calendar || !settings.calendar.url) return 'none';
  const has = (id) => (status.issues || []).some((i) => i.id === id);
  return has('cal-key') ? 'key' : has('cal-link') ? 'link' : has('cal-slow') ? 'slow' : has('cal-update') ? 'update' : 'ok';
}

const events = (n) => `${n} event${n === 1 ? '' : 's'}`;
/** A test that worked outranks the app's older error until the app has fetched again. */
const stateOf = (c) => {
  const fixed = c.memo.fixed;
  const at = c.st.calendar && c.st.calendar.fetchedAt;
  if (c.memo.setup) return 'none';
  const g = googleState(c.s, c.st);
  const stale = ['key', 'link', 'slow'].includes(g) && fixed && fixed.secret === c.s.calendar.secret && fixed.url === c.s.calendar.url && !(at > fixed.at);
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

/** The field and buttons for trying another key; `intro` is what differs between a wrong key and a key link. */
const keyCard = (title, intro) => card(`${cardTitle(title)}
      ${intro}
      <label class="lbl" for="g-newkey">key from your script</label>
      <input type="text" id="g-newkey" data-k="newkey" placeholder="paste the key" autocomplete="off" spellcheck="false" autocapitalize="off">
      <div class="acts"><button type="button" class="btn btn-accent" data-act="fix-key" data-k="fix-key">save and test</button><a class="btn" href="https://script.google.com/home" target="_blank" rel="noopener">open script</a></div>${sayLine('fix')}`);

function topCard(c) {
  if (c.memo.keyIn) return keyCard('use a new key', '<p>this checks the key from your link with your google script, and saves it only if it works.</p>');
  const state = stateOf(c);
  if (state === 'none') {
    // the url as it was when this opened: saving what is typed must not repaint the card under the person's finger
    const url = (c.memo.url ??= c.s.calendar.url || '');
    return card(`<p>see your day, your trips and each day's plans from your google calendar.</p>
      <p><a class="text-btn" href="#settings/devices" data-k="to-devices">already set up on another device?</a></p>
      ${STEPS}${copyButtons}${sayLine('copy')}${urlField(url)}
      <div class="acts"><button type="button" class="btn btn-accent" data-act="save-test" data-k="save-test">save and test</button></div>${sayLine('url')}`);
  }
  if (state === 'key') {
    const phone = isPhone();
    return keyCard('fix the key', `<p>the key on this ${phone ? 'phone' : 'computer'} isn't the one in your google script.</p>
      <p class="way">${phone
    ? "<b>from a device that shows your calendar.</b> there, open settings, other devices, show qr code, and point this phone's camera at it."
    : '<b>from a device that shows your calendar.</b> there, open settings, other devices, copy setup link, and paste it here.'}</p>
      <p class="way">${phone
    ? '<b>from your script.</b> on a computer, open the script, find the line that starts with const SECRET, and copy the text between the quotes. paste it here.'
    : '<b>from your script.</b> open it, find the line that starts with const SECRET, and copy the text between the quotes. paste it here.'}</p>`);
  }
  if (state === 'link' || state === 'slow') {
    const why = (c.st.calendar && c.st.calendar.error) || "google isn't answering.";
    return card(`<p>${esc(why)}</p>${note('check that the web app url under connection details ends in /exec, and that who has access is anyone.')}
      <div class="acts"><button type="button" class="btn btn-accent" data-act="retry" data-k="retry">try again</button></div>${sayLine('retry')}`);
  }
  if (state === 'update') {
    return card(`${cardTitle('update your script')}${UPDATE_STEPS}${copyButtons}${sayLine('copy')}`);
  }
  const fixed = c.memo.fixed;
  if (!fixed) return card(`<p>${esc(connectedLine(c))}</p>`);
  return card(`<p role="status">your calendar is back · ${events(fixed.count)}</p>${isAndroid() ? `<div class="acts">${widgetLinkHTML(c, 'update the widget too')}</div>` : ''}`);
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
    // a url with ?key= on it: the key moves to its own place as soon as it lands
    if (t.id === 'g-url') setTimeout(() => { if (!importLink(c, t) && extractKeyFromUrl(t.value).found) { if (stateOf(c) === 'none') c.memo.setup = true; saveUrl(c, t); } }, 0);
  },
  keydown(e, c) {
    if (e.key !== 'Enter') return;
    const act = { 'g-newkey': 'fix-key', 'g-url': stateOf(c) === 'none' ? 'save-test' : '' }[e.target.id];
    if (!act) return;
    e.preventDefault();
    this.click(c.root.querySelector(`[data-act="${act}"]`), c);
  },
  /** A key that came on a link: show it in the key card and test it. */
  tryKey(c, key) {
    c.memo.keyIn = key;
    c.repaint(true);
    c.root.querySelector('#g-newkey').value = key;
    return fixKey(c, c.root.querySelector('[data-act="fix-key"]'));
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
    } else if (act === 'retry') {
      await test(c, b, 'retry');
    }
  },
};

/** A setup or key link pasted where the web app url goes is used or explained, never saved as the url. */
function importLink(c, field) {
  const setup = field.value.includes(SETUP_PREFIX);
  if (!setup && !field.value.includes(KEY_PREFIX)) return false;
  const line = field.closest('[data-live="details"]') ? 'details' : 'url';
  if (setup) {
    const r = offerSetupLink(field.value);
    if (r.ok) field.value = c.api.getSettings().calendar.url || '';
    say(c.root, line, r.ok ? '' : r.error, !r.ok);
  } else say(c.root, line, 'that link only has the key. paste your web app url here first.', true);
  return true;
}

/** Saves what is in the url field; a key on the link moves into the settings and only the bare url is kept. */
function saveUrl(c, field) {
  if (importLink(c, field)) return false;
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
  if (field && importLink(c, field)) return;
  if (field && extractKeyFromUrl(field.value).found && !saveUrl(c, field)) return;
  const url = field ? field.value.trim() : c.api.getSettings().calendar.url;
  if (!/^https:\/\//.test(url)) { say(c.root, line, 'paste the web app url first. it starts with https:// and ends in /exec.', true); return; }
  say(c.root, line, 'testing. the first time can take a minute.');
  button.disabled = true;
  const secret = c.api.getSettings().calendar.secret;
  let res; let error;
  try { res = await fetchCalendar(url, secret); } catch (e) { error = e; }
  button.disabled = false;
  const s = c.api.getSettings();
  s.calendar.url = url;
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
  if (read.type === 'setup') {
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
    c.memo.keyIn = '';
    c.api.save(s, 'calendar');
    c.repaint(true);
    c.focusTitle();
  } catch (e) {
    button.disabled = false;
    say(c.root, 'fix', keyFailure(e, { fromLink: !!c.memo.keyIn }), true);
  }
}
