// The daily verse card and the install card: small HTML builders plus the install-card rules. The verse logic is in verse.js.
import { icon } from './icons.js';
import { esc } from './render.js';
import { readLink, normalizeVerseSettings } from './verse.js';
import { getRaw, setRaw, remove } from './store.js';

export const INSTALL_DISMISS_KEY = 'hl.installDismissed';
export const INSTALL_DISMISS_MS = 30 * 24 * 3600 * 1000;

/** The card's inner HTML. `entry` is a verse entry, `settings` the app settings (only `verse` is read). */
export function verseCardHTML(entry, settings) {
  const v = normalizeVerseSettings(settings && settings.verse);
  const href = readLink(entry, v);
  return `<div class="eyebrow"><span class="eb-icon">${icon('book', { size: 16 })}</span><span class="eb-text">today's verse</span></div>
    <blockquote class="verse-text" cite="${esc(href)}">${esc(entry.text)}</blockquote>
    <p class="verse-ref">${esc(entry.ref)} <span class="dot">·</span> <span class="ver-tr">bsb</span></p>
    <div class="verse-actions">
      <a class="btn btn-accent" id="verse-read" href="${esc(href)}" target="_blank" rel="noopener">read in context</a>
      <button class="btn" type="button" id="verse-share" data-action="share-verse">share</button>
    </div>`;
}

export function installCardHTML() {
  return `<p class="install-text">put home life on your home screen</p>
    <div class="install-actions"><button class="btn btn-accent" type="button" data-action="install-app">install</button>
      <button class="text-btn" type="button" data-action="install-dismiss">not now</button></div>`;
}

/** True while a dismissal made at `at` (ms) is still in force. Pure. */
export const dismissedRecently = (at, now = Date.now()) => Number.isFinite(at) && at > 0 && now - at < INSTALL_DISMISS_MS;

export function installDismissed(now = Date.now()) {
  return dismissedRecently(parseInt(getRaw(INSTALL_DISMISS_KEY) || '', 10), now);
}
export function dismissInstall(now = Date.now()) { setRaw(INSTALL_DISMISS_KEY, String(now)); }
export function clearInstallDismissal() { remove(INSTALL_DISMISS_KEY); }

/** Show the install card? Not installed or running standalone, home is set, Chrome offered the prompt, and not dismissed lately. Pure. */
export function installCardWanted({ standalone, hasHome, hasPrompt, dismissed }) {
  return !standalone && !!hasHome && !!hasPrompt && !dismissed;
}
