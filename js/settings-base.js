// Shared pieces for the settings sections: small markup helpers, clipboard copying, the script and manifest files.
import { icon } from './icons.js';
import { esc } from './render.js';

export const GO = '<svg class="icon go" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg>';

export const card = (body, cls = '') => (body ? `<section class="card${cls ? ` ${cls}` : ''}">${body}</section>` : '');
export const cardTitle = (t) => `<div class="card-h"><h2>${t}</h2></div>`;
/** An area that is repainted when the app's status changes. */
export const live = (name) => `<div data-live="${name}"></div>`;
export const note = (t) => `<p class="note">${t}</p>`;
/** The one quiet feedback line next to a control. */
export const sayLine = (name) => `<p class="note say" role="status" data-say="${name}"></p>`;

/** A switch whose label sits on the left. `attrs` wires it (data-show="inbox", or data-act="…"). */
export const sw = (attrs, on, text, key) => `<label class="switch"><input type="checkbox" data-k="${esc(key || attrs)}" ${attrs}${on ? ' checked' : ''}><span>${text}</span></label>`;

/** A segmented choice made of radios. opts: [[value, label]]. */
export const seg = (name, legend, opts, cur) => `<fieldset class="choice"><legend class="lbl">${legend}</legend><div class="seg">${opts.map(([v, l]) => `<label><input type="radio" class="vh" name="${name}" value="${v}" data-k="${name}-${v}"${String(cur) === String(v) ? ' checked' : ''}>${l}</label>`).join('')}</div></fieldset>`;

/** A title that opens what is under it. `open` is a Set the caller keeps, so repaints don't close it. */
export const fold = (key, title, body, open) => {
  const on = !!(open && open.has(key));
  return `<button type="button" class="li fold-head" data-fold="${esc(key)}" data-k="fold-${esc(key)}" aria-expanded="${on}"><span>${title}</span>${icon('chevron', { size: 18, className: 'turn' })}</button>
    <div class="fold-body" data-fold-body="${esc(key)}"${on ? '' : ' hidden'}>${body}</div>`;
};

export const options = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('');

/** "18:00" -> "6pm", "18:30" -> "6:30pm". */
export function clockWords(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return '';
  const h = +m[1]; const min = m[2];
  if (min === '00' && h === 12) return 'noon';
  if (min === '00' && h === 0) return 'midnight';
  return `${h % 12 || 12}${min === '00' ? '' : `:${min}`}${h < 12 ? 'am' : 'pm'}`;
}

export const isAndroid = () => /Android/i.test((globalThis.navigator && navigator.userAgent) || '');
export const isPhone = () => /Android|iPhone|iPad|Mobi/i.test((globalThis.navigator && navigator.userAgent) || '');

/**
 * A phone browser tab whose storage an installed app doesn't see: any iPhone or iPad tab, and on android a browser
 * other than Chrome itself. Pure.
 */
export function separateBrowser(ua, installed) {
  if (installed) return false;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Android/i.test(ua) && /SamsungBrowser|Firefox|EdgA|OPR/.test(ua);
}

export function say(root, name, text, err = false) {
  const out = root.querySelector(`[data-say="${name}"]`);
  if (!out) return;
  out.textContent = text;
  out.classList.toggle('err', err);
}

/** Copies text; when the browser refuses, shows it selected in a box after `near` so it can be copied by hand. */
export async function copyText(text, { root, name, near, ok }) {
  let box = near.parentElement.querySelector(':scope > textarea.copy-out');
  try {
    await navigator.clipboard.writeText(text);
    if (box) box.remove();
    say(root, name, ok);
  } catch {
    if (!box) {
      box = document.createElement('textarea');
      box.className = 'copy-out'; box.readOnly = true; box.setAttribute('aria-label', 'text to copy');
      near.after(box);
    }
    box.value = text; box.focus(); box.select();
    say(root, name, "couldn't copy by itself. it's selected below, copy it from there.");
  }
}

// ---------- the script files ----------
const files = {};
/** Fetched once and kept, so a later copy still counts as part of the tap. */
export async function loadFile(name) {
  if (!files[name]) {
    const res = await fetch(`./calendar-bridge/${name}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`http ${res.status}`);
    files[name] = await res.text();
  }
  return files[name];
}
export const personalScript = (text, secret) => text.replace('__PASTE_SECRET_HERE__', secret);
/** The manifest wants the user's own time zone; the browser knows it. */
export function personalManifest(text, zone) {
  return text.replace('__TIME_ZONE__', zone || (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } })() || 'America/New_York');
}
export const preloadFiles = () => { loadFile('Code.gs').catch(() => {}); loadFile('appsscript.json').catch(() => {}); };

export async function copyFile(kind, { root, name, near, secret }) {
  const script = kind === 'script';
  let text;
  try {
    const raw = await loadFile(script ? 'Code.gs' : 'appsscript.json');
    text = script ? personalScript(raw, secret) : personalManifest(raw);
  } catch {
    say(root, name, "couldn't load it. check your connection and try again.", true);
    return;
  }
  await copyText(text, { root, name, near, ok: script ? 'copied. paste it into the script editor.' : 'copied. paste it over appsscript.json.' });
}
