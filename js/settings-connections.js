// Settings → connections besides google: meal plan, rack timer, oura and claude writing.
import { esc } from './render.js';
import { fbConnect, fbDisconnect } from './fb.js';
import { fmtMonthDay } from './time.js';
import { isWorkCalendar } from './calendars.js';
import { MODELS } from './ai.js';
import { card, live, note, sayLine, sw, seg, fold, options, say, copyText } from './settings-base.js';

const FB_HELP = {
  permission: "sign-in isn't allowed here yet. do the one-time step under how to set it up.",
  network: "couldn't reach google. check your connection and try again.",
  'not-connected': 'not connected',
  other: "that didn't work. try again.",
};

/** Connect or disconnect button for a Firebase account; the popup only opens from this tap. */
async function account(c, b, name) {
  b.disabled = true;
  if (b.dataset.act === 'connect') {
    say(c.root, 'account', 'opening google sign-in.');
    try { await fbConnect(name); say(c.root, 'account', 'connected.'); await c.api.reload(name); } catch (err) { say(c.root, 'account', FB_HELP[err.kind] || FB_HELP.other, true); }
  } else {
    await fbDisconnect(name);
    say(c.root, 'account', 'disconnected.');
    await c.api.reload(`${name}-off`);
  }
  b.disabled = false;
  c.repaint(true);
}

const button = (connected) => (connected
  ? '<div class="acts"><button type="button" class="btn" data-act="disconnect" data-k="account">disconnect</button></div>'
  : '<div class="acts"><button type="button" class="btn btn-accent" data-act="connect" data-k="account">connect</button></div>');
const click = (name) => (b, c) => (['connect', 'disconnect'].includes(b.dataset.act) ? account(c, b, name) : undefined);

export const meals = {
  title: 'meal plan',
  html: (c) => `${card(`${live('status')}${sayLine('account')}`)}
    ${card(sw('data-show="dinner"', c.s.show.dinner !== false, 'show dinner in your day'), 'list')}
    ${card(fold('how', 'how to set it up', `<p class="note">sign in with the google account you use in the meal planner. once, in the meal planner's firebase console (recipe-planner-bcd94): authentication, settings, authorized domains, add rmcodesstuff.github.io.</p>`, c.memo.open), 'list')}`,
  live: {
    status: (c) => {
      const m = c.st.meals || {};
      const line = m.connected ? `connected${m.at ? ` · ${m.at}` : ''}${m.dinner ? ` · tonight: ${m.dinner}` : ''}`
        : m.kind && m.kind !== 'not-connected' ? FB_HELP[m.kind] || FB_HELP.other : "not connected. brings tonight's dinner into your day.";
      return `<p>${esc(line)}</p>${button(m.connected)}`;
    },
  },
  click: click('meals'),
};

export const rack = {
  title: 'rack timer',
  html: (c) => `${card(`${live('status')}${sayLine('account')}`)}
    ${card(`${sw('data-show="workout"', c.s.show.workout !== false, "show today's workout")}${seg('wowin', 'best time', [['any', 'any'], ['morning', 'morning'], ['midday', 'midday'], ['evening', 'evening']], c.s.workout.window || 'any')}`)}
    ${live('work')}
    ${card(fold('how', 'how to set it up', '<p class="note">on the same device the rack timer shares its plan by itself. connect its account to see it on your other devices.</p>', c.memo.open), 'list')}`,
  live: {
    status: (c) => {
      const r = c.st.rack || {};
      const line = r.updatedAt ? `from your rack timer · updated ${r.updatedAt}${r.source === 'account' ? ' (account)' : ''}` : r.connected ? 'connected' : 'not connected';
      return `<p>${esc(line)}</p>${button(r.connected)}`;
    },
    work: (c) => {
      const cals = c.st.calendars || [];
      if (!cals.length) return '';
      const chosen = c.s.workout.workCalendars;
      return card(`<p class="lbl first">work calendars (a day with one gets the short workout)</p>${cals.map((x) => sw('data-work', isWorkCalendar(x.name, chosen), esc(x.name), `work:${x.name}`).replace('data-work', `data-work value="${esc(x.name)}"`)).join('')}
        ${Array.isArray(chosen) && chosen.length ? '' : note('picked for you: calendars named work, or a company email.')}`, 'list');
    },
  },
  click: click('rack'),
  change(e, c) {
    const s = c.api.getSettings();
    if (e.target.name === 'wowin') s.workout.window = e.target.value;
    else if (e.target.matches('[data-work]')) s.workout.workCalendars = [...c.root.querySelectorAll('[data-work]:checked')].map((i) => i.value);
    else return;
    c.api.save(s, 'workout');
    c.repaint(true);
  },
};

/** What the oura line says, from the script's answer. Pure. */
export function ouraLine(url, oura, today) {
  if (!url) return 'connect google first. oura comes through your google script.';
  if (!oura) return 'checking.';
  if (oura.version < 2) return 'update your google script first.';
  const d = oura.data;
  if (!d || d.error === 'not_configured' || d.error === 'not_connected') return 'not connected';
  if (!d.ok) return d.message || d.error;
  const score = d.readiness && d.readiness.score;
  if (score == null) return 'connected';
  return `connected · readiness ${Math.round(score)} ${!d.day || d.day === today ? 'today' : `on ${fmtMonthDay(d.day).toLowerCase()}`}`;
}

const OURA_APPS = 'https://cloud.ouraring.com/oauth/applications';
export const oura = {
  title: 'oura',
  html: (c) => `${card(live('status'))}
    ${card(sw('data-show="oura"', c.s.show.oura !== false, "show last night's sleep"), 'list')}
    ${card(fold('how', 'how to set it up', `<ol class="steps">
      <li>make an app at <a href="${OURA_APPS}" target="_blank" rel="noopener">cloud.ouraring.com</a> with the daily scope. its redirect uri is your web app url.
        <div class="acts"><button type="button" class="btn" data-act="copy-redirect" data-k="copy-redirect">copy web app url</button></div>${sayLine('redirect')}</li>
      <li>in your google script, project settings, script properties, add OURA_CLIENT_ID and OURA_CLIENT_SECRET.</li>
      <li>tap connect oura above and allow it.</li></ol>
      ${note('needs an oura membership for gen3 and newer rings.')}`, c.memo.open), 'list')}`,
  live: {
    status: (c) => {
      const { url, secret } = c.s.calendar;
      const line = ouraLine(url, c.st.oura, c.st.today);
      const href = url ? `${url}${url.includes('?') ? '&' : '?'}action=oura-connect&key=${encodeURIComponent(secret)}` : '';
      return `<p>${esc(line)}</p><div class="acts">${url ? `<a class="btn${line.startsWith('connected') ? '' : ' btn-accent'}" data-k="connect" target="_blank" rel="noopener" href="${esc(href)}">connect oura</a>` : '<a class="btn" data-k="connect" href="#settings/google">open google</a>'}</div>`;
    },
  },
  async click(b, c) {
    if (b.dataset.act !== 'copy-redirect') return;
    const url = c.s.calendar.url;
    if (!url) { say(c.root, 'redirect', 'connect google first.', true); return; }
    await copyText(url, { root: c.root, name: 'redirect', near: b.parentElement, ok: 'copied.' });
  },
};

export const claude = {
  title: 'claude writing',
  html: (c) => `${card(`${live('status')}${sw('data-act="ai-on"', c.s.ai.enabled, 'let claude write the forecast')}
      <label class="lbl" for="ai-key">api key</label>
      <div class="inline"><input type="password" id="ai-key" data-k="key" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="sk-ant-…" value="${esc(c.s.ai.key || '')}"><button type="button" class="btn" data-act="show-key" data-k="show-key" aria-controls="ai-key">show</button></div>
      ${sayLine('ai')}
      <label class="lbl" for="ai-model">model</label>
      <select id="ai-model" data-k="model">${options(MODELS.map((m) => [m.id, m.label]), c.s.ai.model)}</select>
      ${note('your key stays on this device and is sent only to anthropic. <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">get a key</a>')}`)}`,
  live: {
    status: (c) => {
      const err = c.st.ai && c.st.ai.error;
      const on = c.s.ai.enabled && c.s.ai.key;
      return `<p${err && on ? ' class="err"' : ''}>${esc(on ? (err ? `claude: ${err}` : 'on') : 'off. the forecast is written on your device.')}</p>`;
    },
  },
  click(b, c) {
    if (b.dataset.act !== 'show-key') return;
    const k = c.root.querySelector('#ai-key');
    const show = k.type === 'password';
    k.type = show ? 'text' : 'password'; b.textContent = show ? 'hide' : 'show';
  },
  change(e, c) {
    const t = e.target;
    const s = c.api.getSettings();
    if (t.dataset.act === 'ai-on') s.ai.enabled = t.checked;
    else if (t.id === 'ai-key') { s.ai.key = t.value.trim(); say(c.root, 'ai', s.ai.key ? 'key saved.' : 'key removed.'); }
    else if (t.id === 'ai-model') s.ai.model = t.value;
    else return;
    c.api.save(s, 'ai');
    c.repaint();
  },
};
