// The daily verse on the page: a small HTML builder. The verse logic is in verse.js.
import { icon } from './icons.js';
import { esc } from './render.js';
import { readLink, normalizeVerseSettings } from './verse.js';

/** The card's inner HTML. `entry` is a verse entry, `settings` the app settings (only `verse` is read). */
export function verseCardHTML(entry, settings) {
  const v = normalizeVerseSettings(settings && settings.verse);
  const href = readLink(entry, v);
  return `<blockquote cite="${esc(href)}">${esc(/^[“"]/.test(entry.text) ? entry.text : `“${entry.text}”`)}</blockquote>
    <p class="ref"><a class="text-btn" data-k="verse-read" href="${esc(href)}" target="_blank" rel="noopener">${esc(entry.ref.toLowerCase())} · read the chapter</a>
      <button class="icon-btn" type="button" data-k="verse-share" data-action="share-verse" aria-label="share the verse">${icon('share', { size: 19 })}</button></p>`;
}
