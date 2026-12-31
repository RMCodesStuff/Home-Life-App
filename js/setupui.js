// Settings → other devices, android widget and install, the QR code, and the confirm sheet for an incoming setup link.
import { buildSetupLink, parseSetupHash, applySetup, summarizeSetup, encodePayload, parseKeyHash, SETUP_PREFIX, KEY_PREFIX } from './devicesetup.js';
import { icon } from './icons.js';
import { encodePlan, loadPlan } from './plan.js';
import { esc } from './render.js';
import { card, live, note, sayLine, sw, say, copyText, isAndroid, isPhone, separateBrowser } from './settings-base.js';

export const QR_LIB_URL = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';

// ---------- QR ----------
let qrLoading = null;
/** Loads the qrcode-generator UMD build once. Resolves to the global `qrcode` function, rejects if the CDN is unreachable. */
export function loadQr() {
  if (globalThis.qrcode) return Promise.resolve(globalThis.qrcode);
  if (!qrLoading) {
    qrLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = QR_LIB_URL; s.async = true;
      s.onload = () => (globalThis.qrcode ? resolve(globalThis.qrcode) : reject(new Error('qr library missing')));
      s.onerror = () => reject(new Error('qr library failed to load'));
      document.head.appendChild(s);
    });
  }
  return qrLoading;
}

/** SVG markup for `text`, dark modules on white with a 4-module quiet zone (scans on a dark screen). Throws if it does not fit. */
export function qrSvg(qrcode, text) {
  const qr = qrcode(0, 'L');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const q = 4;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  const size = n + q * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code for the setup link" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// ---------- a connection known to be bad ----------
/** 'link' when the saved address doesn't lead to the script, 'key' when the script refuses the key, else ''. */
const knownBad = (issues) => ['link', 'key'].find((x) => (issues || []).some((i) => i.id === `cal-${x}`)) || '';
/** What may be handed to another device: a refused key stays here, and so does the whole connection when the link is dead. Pure. */
export function shareable(settings, issues) {
  const bad = knownBad(issues);
  if (!bad) return settings;
  return { ...settings, calendar: { url: bad === 'link' ? '' : settings.calendar.url, secret: '' } };
}
const fixNotice = (text) => card(`<div class="notice">${icon('alert', { size: 20 })}<div>${text}<br><a class="btn btn-accent" data-k="fix-cal-key" href="#settings/google">fix it</a></div></div>`);

// ---------- other devices ----------
/** Through connect/, so the other device updates its app before it reads the link. */
const currentLink = (c) => buildSetupLink(new URL('connect/', location.origin + location.pathname).href, shareable(c.api.getSettings(), c.st.issues), { includeClaudeKey: !!c.memo.claude });

async function paintQr(c) {
  const box = c.root.querySelector('.qr-box');
  const btn = c.root.querySelector('[data-act="qr"]');
  c.memo.qrBad = knownBad(c.st.issues);
  if (!c.memo.qr) { box.hidden = true; box.innerHTML = ''; btn.textContent = 'show qr code'; return; }
  try {
    box.innerHTML = qrSvg(await loadQr(), currentLink(c));
    box.hidden = false;
    btn.textContent = 'hide qr code';
  } catch (err) {
    c.memo.qr = false; box.hidden = true; btn.textContent = 'show qr code';
    if (String(err && err.message).includes('overflow')) say(c.root, 'link', "there's too much in your settings for a qr code. copy the setup link instead.", true);
    else btn.hidden = true;
  }
}

export const devices = {
  title: 'other devices',
  html: () => `${live('wrong')}${card(`<p>open the link or scan the code on another phone or computer to give it your home and these settings.</p>
      <div class="acts"><button type="button" class="btn btn-accent" data-act="copy-link" data-k="copy-link">copy setup link</button><button type="button" class="btn" data-act="qr" data-k="qr">show qr code</button></div>
      ${sayLine('link')}<div class="qr-box" hidden></div>
      ${sw('data-act="claude"', false, 'include claude key', 'claude')}
      ${note('the link carries your google key and home. send it only to yourself or someone in your home.')}`)}
    ${card(`<label class="lbl" for="d-paste">paste a setup link</label>
      <div class="inline"><input type="text" id="d-paste" data-k="paste" autocomplete="off" spellcheck="false" autocapitalize="off"><button type="button" class="btn" data-act="use-link" data-k="use-link">use it</button></div>${sayLine('paste')}`)}`,
  live: {
    wrong(c) {
      const bad = knownBad(c.st.issues);
      // a code or copied text already on screen was made before this was known (or before the fix)
      if (c.memo.qrBad !== undefined && c.memo.qrBad !== bad) {
        c.root.querySelector('textarea.copy-out')?.remove();
        paintQr(c);
      }
      if (!bad) return '';
      const device = isPhone() ? 'phone' : 'computer';
      return fixNotice(bad === 'link' ? `the google link on this ${device} doesn't work, so the link and code below leave it out.`
        : `the key on this ${device} doesn't match your google script, so the link and code below leave it out.`);
    },
  },
  // find out early whether the qr library can load, so the button is hidden rather than failing on tap
  mount(c) { loadQr().catch(() => { const b = c.root.querySelector('[data-act="qr"]'); if (b) b.hidden = true; }); },
  async click(b, c) {
    const act = b.dataset.act;
    if (act === 'copy-link') {
      c.memo.qrBad = knownBad(c.st.issues);
      await copyText(currentLink(c), { root: c.root, name: 'link', near: b.parentElement, ok: 'copied. open it on the other device.' });
    } else if (act === 'qr') {
      c.memo.qr = !c.memo.qr; say(c.root, 'link', '');
      await paintQr(c);
    } else if (act === 'use-link') {
      const field = c.root.querySelector('#d-paste');
      const r = offerSetupLink(field.value);
      say(c.root, 'paste', r.ok ? '' : r.error, !r.ok);
      if (r.ok) field.value = '';
    }
  },
  change(e, c) {
    if (e.target.dataset.act !== 'claude') return;
    c.memo.claude = e.target.checked;
    const out = c.root.querySelector('textarea.copy-out');
    if (out) out.remove();
    paintQr(c);
  },
  keydown(e, c) {
    if (e.key === 'Enter' && e.target.id === 'd-paste') { e.preventDefault(); this.click(c.root.querySelector('[data-act="use-link"]'), c); }
  },
};

// ---------- android widget ----------
/**
 * The link that hands this phone's setup (and trip plan) to the widget app. The Claude key is never in it, and the page
 * opened when the app isn't installed carries nothing. Pure.
 */
export function widgetIntent(settings, { plan = '', apk }) {
  const data = `d=${encodeURIComponent(encodePayload(settings))}${plan ? `&p=${encodeURIComponent(plan)}` : ''}`;
  return `intent://setup?${data}#Intent;scheme=homelife;package=io.github.rmcodesstuff.homelife.widget;S.browser_fallback_url=${encodeURIComponent(apk)};end`;
}

let packed = { of: '', payload: '' }; // the plan is compressed asynchronously, so it is kept ready for the link
/** A real link (an intent only opens from a tap on one). */
export function widgetLinkHTML(c, label, cls = 'btn') {
  const plan = loadPlan();
  const of = plan ? JSON.stringify(plan) : '';
  if (of !== packed.of) {
    packed = { of, payload: '' };
    if (plan) encodePlan(plan).then((payload) => { if (packed.of === of) { packed.payload = payload; c.repaint(); } }).catch(() => {});
  }
  const href = widgetIntent(c.s, { plan: packed.payload, apk: new URL('./android/', location.href).href });
  return `<a class="${cls}" data-k="widget-setup" href="${esc(href)}">${label}</a>`;
}

export const widget = {
  title: 'android widget',
  html: () => live('steps'),
  live: {
    steps: (c) => (isAndroid()
      ? (knownBad(c.st.issues) ? fixNotice("google isn't working on this phone, so the widget can't get your calendar from it. until it's fixed, let the widget read the phone's own calendar.") : '') + card(`<ol class="steps plain"><li><a class="btn" data-k="apk" href="./android/">1 get the app</a></li><li>${widgetLinkHTML(c, '2 set up the widget', 'btn btn-accent')}</li></ol>
          ${note("no calendar in the widget? open the widget app and tap <b>use this phone's calendar</b>.")}
          ${note('do step 2 again when you change your home, key or calendars.')}`)
      : card('<p>open this page on your android phone.</p><div class="acts"><a class="btn" data-k="apk" href="./android/">about the widget app</a></div>')),
  },
};

// ---------- install ----------
let installEvent = null;
export const keepInstallEvent = (e) => { installEvent = e; };
export const install = {
  title: 'install',
  html: () => live('install'),
  live: {
    install: (c) => card(c.st.installed ? '<p>home life is installed on this device.</p>'
      : installEvent ? '<p>put home life on your home screen.</p><div class="acts"><button type="button" class="btn btn-accent" data-act="install" data-k="install">install</button></div>'
        : `<p>${isAndroid() ? 'in chrome, open the ⋮ menu and choose add to home screen.' : "in your browser's menu, choose install or add to home screen."}</p>`),
  },
  async click(b, c) {
    if (b.dataset.act !== 'install' || !installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch { /* ignore */ }
    installEvent = null;
    c.repaint(true);
  },
};

// ---------- incoming link ----------
function toast(text) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  setTimeout(() => { if (el.textContent === text) el.hidden = true; }, 9000);
}

/** A small dialog. Escape closes it; focus starts on the first button. */
function sheet(html) {
  const d = document.createElement('dialog');
  d.className = 'sheet confirm';
  d.setAttribute('aria-labelledby', 'setup-confirm-h');
  d.innerHTML = `<div class="confirm-inner">${html}</div>`;
  document.body.appendChild(d);
  const close = () => { d.close(); d.remove(); };
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.showModal();
  d.querySelector('button').focus();
  return { d, close };
}

/**
 * `onGoogle` is given when taking only the google connection is offered. `link` is given when this browser's storage is
 * not the installed app's, so the link can be taken over there.
 */
function confirmSheet(lines, { onUse, onGoogle, link }) {
  const { d, close } = sheet(`
      <h2 id="setup-confirm-h">${onGoogle ? 'use this setup link?' : 'set up this device with these settings?'}</h2>
      <p class="note">${onGoogle ? 'only google connects your calendar and leaves the rest of this device as it is.' : 'they replace the ones on this device.'}</p>
      <ul class="confirm-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      ${link ? note('this sets up this browser. if you use the installed app, open it, go to settings, other devices, and paste the link there.') : ''}
      <div class="acts">${onGoogle ? '<button class="btn btn-accent" type="button" id="setup-google">only google</button>' : ''}
        <button class="btn${onGoogle ? '' : ' btn-accent'}" type="button" id="setup-use">${onGoogle ? 'use all settings' : 'use these settings'}</button>
        ${link ? '<button class="btn" type="button" id="setup-copy">copy link</button>' : ''}
        <button class="btn" type="button" id="setup-cancel">cancel</button></div>
      ${link ? sayLine('setup-copy') : ''}`);
  d.querySelector('#setup-google')?.addEventListener('click', () => { close(); onGoogle(); });
  d.querySelector('#setup-use').addEventListener('click', () => { close(); onUse(); });
  d.querySelector('#setup-cancel').addEventListener('click', close);
  const copy = d.querySelector('#setup-copy');
  if (copy) copy.addEventListener('click', () => copyText(link, { root: d, name: 'setup-copy', near: copy.parentElement, ok: 'copied. now open your home life app.' }));
}

let app = null; // {getSettings, apply, connect, installed}, handed over at boot
/** Both ways in (an opened link, a pasted one) end at the same confirm sheet. `hash` is the link's #setup=… part. */
function offer(parsed, hash) {
  if (!app || document.querySelector('dialog.confirm')) return;
  const current = app.getSettings();
  const merged = applySetup(current, parsed.settings);
  const cal = parsed.settings.calendar;
  const onlyGoogle = !!(current.home && cal && cal.url && cal.secret);
  const separate = separateBrowser(navigator.userAgent, !!(app.installed && app.installed()));
  confirmSheet(summarizeSetup(merged, { includesClaudeKey: !!parsed.settings.ai, keepsKey: !!(cal && cal.url && !cal.secret) }),
    { onUse: () => app.apply(merged), onGoogle: onlyGoogle ? () => app.connect({ url: cal.url, key: cal.secret }) : null, link: separate ? `${location.origin}${location.pathname}${hash}` : '' });
}

/** A pasted setup or key link (or just its #setup=… / #key=… part). */
export function offerSetupLink(text) {
  const raw = String(text || '').trim();
  const keyAt = raw.indexOf(KEY_PREFIX);
  if (keyAt >= 0) {
    const { key } = parseKeyHash(raw.slice(keyAt));
    if (!key) return { ok: false, error: 'that key link is damaged or cut off. copy it again.' };
    if (app) app.connect({ key });
    return { ok: true };
  }
  const at = raw.indexOf(SETUP_PREFIX);
  if (at < 0) return { ok: false, error: "that isn't a setup link. copy it again on the other device." };
  const hash = raw.slice(at).split(/\s/)[0];
  const parsed = parseSetupHash(hash);
  if (!parsed.ok) return parsed;
  offer(parsed, hash);
  return { ok: true };
}

/**
 * Call on boot. If the address has `#setup=…`: clears it from the address bar at once, then either shows a one-line error
 * or the confirm sheet. `apply(mergedSettings)` is called only after "use these settings".
 */
export function offerSetupFromHash({ getSettings, apply, connect, installed }) {
  app = { getSettings, apply, connect, installed };
  if (!String(location.hash).startsWith(SETUP_PREFIX)) return false;
  const hash = location.hash;
  const parsed = parseSetupHash(hash);
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  if (!parsed.ok) toast(parsed.error);
  else offer(parsed, hash);
  return true;
}
