// "Finish setting up": what is broken or unfinished on THIS device, one plain sentence and one button each. Pure rules + markup.
import { addDays } from './time.js';
import { getJSON, setJSON } from './store.js';
import { icon } from './icons.js';
import { esc } from './render.js';

export const SETUP_DISMISS_KEY = 'hl.setup.dismissed';
export const SETUP_DISMISS_MS = 14 * 24 * 3600 * 1000;

const GOOGLE = { label: 'open google settings', section: 'calendar' };

/**
 * Every open item, most important first: [{id, text, button: {label, section} | null}].
 * `section` is a settings section id without the "set-" prefix. Nothing left = [].
 * Inputs (all already in the app's state): hasCalendarUrl, calError ({kind}), calFails (consecutive failed refreshes),
 * bridge (the cached bridge answer), show (settings.show), mealStatus / rackStatus (fbStatus results or null),
 * hasRackData (this device already has a rack timer plan), today.
 */
export function setupIssues({ hasCalendarUrl = false, calError = null, calFails = 0, bridge = null, show = {}, mealStatus = null, rackStatus = null, hasRackData = false, today = '' } = {}) {
  const out = [];
  const add = (id, text, button = null) => out.push({ id, text, button });
  const failed = !!calError;

  if (!hasCalendarUrl) add('cal-none', "connect your google calendar to see your day, your trips and each day's plans.", { label: 'connect', section: 'calendar' });
  else if (calError && calError.kind === 'unauthorized') {
    add('cal-key', "this device's private key doesn't match your google script. on a device where your day shows events, open settings → other devices → show qr code, and scan it here.", { label: 'open other devices', section: 'devices' });
  } else if (calError && (calError.kind === 'timeout' || calError.kind === 'network')) {
    if (calFails >= 2) add('cal-slow', 'your google script is slow to answer, so your day may be out of date. give it a minute, then check the link in settings.', GOOGLE);
  } else if (calError) add('cal-link', "your google script link isn't answering properly. check the web app url in settings.", GOOGLE);

  const b = hasCalendarUrl && !failed ? bridge : null;
  if (b && b.version < 3) add('cal-update', 'your google script is out of date. update it to add park hours, drive times and the morning rundown.', { label: 'update it', section: 'calendar' });
  if (b && b.version >= 2 && show.inbox !== false && b.inbox && b.inbox.ok === false && b.inbox.error !== 'disabled') {
    add('gmail', 'turn on "waiting on you": in the script editor add the gmail api service, run doGet, then deploy a new version.', GOOGLE);
  }
  if (b && b.version >= 3 && show.birthdays !== false && b.birthdays && b.birthdays.ok === false && b.birthdays.error !== 'disabled') {
    add('birthdays', 'turn on birthdays: in the script editor add the people api service, run doGet, then deploy a new version.', GOOGLE);
  }
  if (show.dinner !== false && mealStatus && mealStatus.connected === false && mealStatus.kind === 'not-connected') {
    add('meals', 'connect your meal plan for dinner tonight.', { label: 'connect', section: 'meals' });
  }
  if (show.workout !== false && rackStatus && rackStatus.connected === false && rackStatus.kind === 'not-connected' && !hasRackData) {
    add('workout', "connect your rack timer to see today's workout on every device.", { label: 'connect', section: 'workout' });
  }
  if (b && b.version >= 3 && show.rundown !== false && today && b.briefing) {
    const br = b.briefing;
    const missing = br.ok ? br.forDate < addDays(today, -1) : br.error === 'not_found';
    if (missing) add('rundown', "your morning rundown from claude isn't running yet. ask claude to set up the home life morning rundown.");
  }
  return out;
}

// ---------- dismissals (14 days, this device) ----------
/** {id: ms} of dismissals still in force. */
export function activeDismissals(raw, now = Date.now()) {
  const out = {};
  if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (Number.isFinite(v) && now - v < SETUP_DISMISS_MS) out[k] = v;
  return out;
}
export const visibleIssues = (issues, dismissed, now = Date.now()) => {
  const d = activeDismissals(dismissed, now);
  return issues.filter((i) => !(i.id in d));
};
export const loadDismissed = () => getJSON(SETUP_DISMISS_KEY) || {};
export function dismissIssue(id, now = Date.now()) {
  const d = activeDismissals(loadDismissed(), now);
  d[id] = now;
  setJSON(SETUP_DISMISS_KEY, d);
}

export const setupHeading = (n) => `finish setting up · ${n} ${n === 1 ? 'thing' : 'things'}`;

/** The card's inner HTML ('' when nothing is left). */
export function setupCardHTML(issues) {
  if (!issues.length) return '';
  const rows = issues.map((i) => `<li class="su-item"><p class="su-text">${esc(i.text)}</p>
      <div class="su-actions">${i.button ? `<button class="btn" type="button" data-action="setup-open" data-section="${esc(i.button.section)}">${esc(i.button.label)}</button>` : ''}
        <button class="text-btn su-dismiss" type="button" data-action="setup-dismiss" data-id="${esc(i.id)}">dismiss</button></div></li>`).join('');
  return `<div class="eyebrow"><span class="eb-icon">${icon('gear', { size: 16 })}</span><span class="eb-text">${esc(setupHeading(issues.length))}</span></div>
    <ul class="su-list">${rows}</ul>`;
}
