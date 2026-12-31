// What is broken or still to do on THIS device, one plain sentence each. Pure rules.
import { addDays } from './time.js';
import { isPhone } from './settings-base.js';

/** The start of every "no calendar" sentence, worded for the device in hand. */
export const calendarHidden = (phone = isPhone()) => `your calendar isn't showing on this ${phone ? 'phone' : 'computer'}.`;

/**
 * Every open item, most important first: [{id, level: 'broken'|'todo', text, button: {label, section} | null}].
 * 'broken' shows on top of the settings menu (and as a dot on its tab); 'todo' only inside its own section.
 * Inputs (all already in the app's state): hasCalendarUrl, calError ({kind}), calFails (consecutive failed refreshes),
 * hasCalendarData (cached or fresh), bridge (the cached bridge answer), show (settings.show), mealStatus / rackStatus (fbStatus results or null),
 * hasRackData (this device already has a rack timer plan), today, phone (words the sentence for a phone or a computer).
 */
export function setupIssues({ hasCalendarUrl = false, calError = null, calFails = 0, hasCalendarData = false, bridge = null, show = {}, mealStatus = null, rackStatus = null, hasRackData = false, today = '', phone = isPhone() } = {}) {
  const out = [];
  const add = (id, level, text, label, section) => out.push({ id, level, text, button: section ? { label, section } : null });
  const broken = (id, text) => add(id, 'broken', text, 'fix it', 'google');
  const failed = !!calError;
  const here = calendarHidden(phone);

  if (!hasCalendarUrl) add('cal-none', 'todo', "connect google to see your day, your trips and each day's plans.", 'connect', 'google');
  else if (calError && calError.kind === 'unauthorized') broken('cal-key', `${here} its key doesn't match your google script.`);
  else if (calError && (calError.kind === 'timeout' || calError.kind === 'network')) {
    // one miss is nothing to report while there is still a calendar to show
    if (calFails >= (hasCalendarData ? 2 : 1)) broken('cal-slow', hasCalendarData ? 'google is slow to answer, so your day may be out of date.' : `${here} google isn't answering.`);
  } else if (calError && calError.kind === 'script') broken('cal-script', `${here} your google script ran into an error.`);
  else if (calError) broken('cal-link', `${here} the google link saved here doesn't lead to it.`);

  const b = hasCalendarUrl && !failed ? bridge : null;
  if (b && b.version < 3) broken('cal-update', 'your google script is out of date. updating it adds park hours, drive times and the rundown.');
  if (b && b.version >= 2 && show.inbox !== false && b.inbox && b.inbox.ok === false && b.inbox.error !== 'disabled') {
    add('gmail', 'todo', 'turn on waiting on you: in the script editor add the gmail api service, run doGet, then deploy a new version.');
  }
  if (b && b.version >= 3 && show.birthdays !== false && b.birthdays && b.birthdays.ok === false && b.birthdays.error !== 'disabled') {
    add('birthdays', 'todo', 'turn on birthdays: in the script editor add the people api service, run doGet, then deploy a new version.');
  }
  if (show.dinner !== false && mealStatus && mealStatus.connected === false && mealStatus.kind === 'not-connected') {
    add('meals', 'todo', 'connect your meal plan for dinner tonight.', 'connect', 'meals');
  }
  if (show.workout !== false && rackStatus && rackStatus.connected === false && rackStatus.kind === 'not-connected' && !hasRackData) {
    add('workout', 'todo', "connect your rack timer to see today's workout on every device.", 'connect', 'rack');
  }
  if (b && b.version >= 3 && show.rundown !== false && today && b.briefing) {
    const br = b.briefing;
    const missing = br.ok ? br.forDate < addDays(today, -1) : br.error === 'not_found';
    if (missing) add('rundown', 'todo', 'no rundown yet. ask claude to run the home life morning rundown.');
  }
  return out;
}
