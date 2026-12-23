// Settings → you: home, look, daily verse and evening.
import { esc } from './render.js';
import { placeLabel } from './geo.js';
import { eveningStart } from './evening.js';
import { TRANSLATIONS, normalizeVerseSettings } from './verse.js';
import { card, live, note, sw, seg, options } from './settings-base.js';

const saveWith = (c, kind, fn) => { const s = c.api.getSettings(); fn(s); c.api.save(s, kind); c.repaint(); };

export const home = {
  title: 'home',
  html: (c) => `${card(`${live('current')}<div class="city-picker" data-picker="home"></div>`)}
    ${card(`<label class="lbl" for="home-label">what to call it</label><input type="text" id="home-label" data-k="label" maxlength="24" placeholder="home" value="${esc(c.s.homeLabel || 'home')}">`)}`,
  live: { current: (c) => `<p class="now-home">${c.s.home ? `home is ${esc(placeLabel(c.s.home).toLowerCase())}` : 'no home set yet'}</p>` },
  mount(c) {
    c.picker(c.root.querySelector('[data-picker="home"]'), { prefix: 'set', placeholder: 'search for a city', onPick: (place) => saveWith(c, 'home', (s) => { s.home = place; }) });
  },
  change(e, c) {
    if (e.target.id === 'home-label') saveWith(c, 'label', (s) => { s.homeLabel = e.target.value.trim().toLowerCase() || 'home'; });
  },
};

export const look = {
  title: 'look',
  html: (c) => `${card(`${seg('units', 'units', [['imperial', '°F'], ['metric', '°C']], c.s.units)}${seg('theme', 'theme', [['auto', 'auto'], ['dark', 'dark'], ['light', 'light']], c.s.theme)}`)}
    ${card(`${sw('data-show="speak"', c.s.show.speak !== false, 'read aloud button')}${sw('data-show="countdowns"', c.s.show.countdowns !== false, 'countdowns to what is coming')}`, 'list')}`,
  change(e, c) {
    const { name, value } = e.target;
    if (name === 'units' || name === 'theme') saveWith(c, name, (s) => { s[name] = value; });
  },
};

export const verse = {
  title: 'daily verse',
  html: (c) => {
    const v = normalizeVerseSettings(c.s.verse);
    return `${card(sw('data-act="verse-on"', v.enabled, "show today's verse"), 'list')}
      ${card(`${seg('vopen', 'open chapters in', [['app', 'bible app'], ['gateway', 'bible gateway']], v.opener)}
        <label class="lbl" for="verse-tr">translation for the chapter</label>
        <select id="verse-tr" data-k="tr">${options(TRANSLATIONS.map((t) => [t.code, t.label]), v.translation)}</select>
        ${note('the verse on the card is from the berean standard bible.')}`)}`;
  },
  change(e, c) {
    const t = e.target;
    const patch = t.dataset.act === 'verse-on' ? { enabled: t.checked } : t.name === 'vopen' ? { opener: t.value } : t.id === 'verse-tr' ? { translation: t.value } : null;
    if (patch) saveWith(c, 'verse', (s) => { s.verse = { ...normalizeVerseSettings(s.verse), ...patch }; });
  },
};

export const evening = {
  title: 'evening',
  html: (c) => `${card(`${sw('data-act="evening-on"', c.s.evening.enabled !== false, 'show tomorrow in the evening')}
    <label class="lbl" for="evening-start">starting at</label><input type="time" id="evening-start" data-k="start" value="${esc(eveningStart(c.s.evening))}">
    ${note('from then until midnight, today looks ahead to tomorrow.')}`)}`,
  change(e, c) {
    const t = e.target;
    if (t.dataset.act === 'evening-on') saveWith(c, 'evening', (s) => { s.evening.enabled = t.checked; });
    if (t.id === 'evening-start') saveWith(c, 'evening', (s) => { s.evening.start = /^\d{2}:\d{2}$/.test(t.value) ? t.value : '18:00'; });
  },
};
