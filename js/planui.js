// Trip plan UI: the card, the whole-trip sheet and the confirm sheet for an incoming plan link (#plan=…).
// Every string from a plan is untrusted: it all goes through esc() before it reaches HTML.
import { esc, cardHead } from './render.js';
import { icon } from './icons.js';
import { fmtDateRange, fmtDateLong } from './time.js';
import { isOpen, todoDefaultOpen } from './uistate.js';
import { PLAN_PREFIX, decodePlan, planRange, rowOf } from './plan.js';

// the app wires these in at boot: {getPlan, getDone, setPlan(plan), removePlan(), setDone(id, on)}
export let host = null;
export function initPlanUI(h) { host = h; }

// ---------- rows ----------
const tick = (attr, id, checked, label) => `<input type="checkbox" class="tick" ${attr}="${esc(id)}" data-k="${esc(`${attr}:${id}`)}"${checked ? ' checked' : ''} aria-label="${esc(label)}">`;
const muted = (text) => (text ? `<span class="s">${esc(text)}</span>` : '');
const fold = (key, open, text) => `<button class="fold" type="button" data-toggle="${esc(key)}" data-k="${esc(key)}" aria-expanded="${open}">${esc(text)}${icon('chevron', { size: 18 })}</button>`;

/**
 * One stop. In the card the title opens where, who, note and family; tags and live waits are one muted line.
 * The whole-trip sheet shows everything, no toggle.
 */
function rowHTML(r, { now = false, sheet = false } = {}) {
  const short = [...r.tags.map((t) => t.label), ...(r.waits || []).map((w) => `${w.name} ${w.minutes} min`)].join(' · ');
  const detail = [muted(r.where), muted(r.who), muted(r.note), muted(r.family)].join('');
  const key = `row:${r.id}`;
  const open = sheet || isOpen(key, now);
  const title = !sheet && detail
    ? `<button class="ti" type="button" data-toggle="${esc(key)}" data-k="${esc(key)}" aria-expanded="${open}">${esc(r.title)}</button>`
    : `<span class="ti">${esc(r.title)}</span>`;
  return `<li class="ev stop${now ? ' next' : ''}"><span class="tm">${now ? 'now' : esc(r.clock)}</span>${title}${tick('data-plan-item', r.id, r.done, `done: ${r.title}`)}${muted(short)}${open ? detail : ''}</li>`;
}
const list = (rows, opts = {}) => (rows.length ? `<ol>${rows.map((r) => rowHTML(r, { ...opts, now: opts.current === r.id })).join('')}</ol>` : '');
const todoItem = (c, done) => `<li><label class="ticked">${tick('data-plan-check', c.id, done, c.text)}<span>${esc(c.text)}${c.due ? ` · by ${esc(fmtDateRange(c.due, c.due))}` : ''}</span></label></li>`;
/** The to-do fold: open when short, before the first stop or looking ahead. */
const todoHTML = (todo, v) => {
  if (!todo.length) return '';
  const open = isOpen('todo', todoDefaultOpen({ count: todo.length, status: v.status, mode: v.mode }));
  return `${fold('todo', open, `to do · ${todo.length}`)}${open ? `<ul>${todo.map((c) => todoItem(c, false)).join('')}</ul>` : ''}`;
};
const footHTML = (plan) => `<p class="plan-foot"><button class="btn" type="button" data-action="open-plan" data-k="open-plan">whole trip</button>${plan.source ? `<a class="text-btn" href="${esc(plan.source)}" target="_blank" rel="noopener">original plan</a>` : ''}</p>`;

// ---------- the card ----------
export function planCardHTML(v) {
  if (!v) return '';
  if (v.mode === 'soon') {
    return `${cardHead(v.plan.title, v.label)}
      <p class="sub">first day is ${esc(fmtDateLong(v.day.date))}${v.day.title ? ` · ${esc(v.day.title)}` : ''}</p>
      ${todoHTML(v.todo, v)}${footHTML(v.plan)}`;
  }
  const head = `${cardHead(v.day.title || fmtDateLong(v.day.date), v.day.hours || '')}${v.day.summary ? `<p class="sub">${esc(v.day.summary)}</p>` : ''}`;
  if (v.mode === 'tomorrow') {
    return `${head}<p class="note">tomorrow's plan</p>${list(v.items)}
      ${v.more ? `<p class="sub">and ${v.more} more</p>` : ''}${todoHTML(v.todo, v)}${footHTML(v.plan)}`;
  }
  let note = '';
  if (v.status === 'before') note = `first stop ${v.nextIn}`;
  else if (v.status === 'during') note = v.next ? `next ${v.nextIn}` : "that's the last stop on the plan";
  else if (v.status === 'after') note = `that's the plan for today${v.tomorrow ? ` · tomorrow is ${v.tomorrow.title || 'the next day'}` : ''}`;
  else note = 'nothing planned for today';
  const open = isOpen('earlier');
  const earlier = v.earlier.length ? `${fold('earlier', open, `${v.earlier.length} earlier`)}${open ? list(v.earlier) : ''}` : '';
  return `${head}<p class="note">${esc(note)}</p>${earlier}${list(v.upcoming, { current: v.current && v.current.id })}${todoHTML(v.todo, v)}${footHTML(v.plan)}`;
}

// ---------- the whole-trip sheet ----------
function heightsHTML(heights) {
  if (!heights.length) return '';
  const parks = [...new Set(heights.map((h) => h.park))];
  return `<section class="plan-sec"><h3>ride heights</h3>${parks.map((p) => {
    const list = heights.filter((h) => h.park === p);
    const some = list.filter((h) => h.min > 0).sort((a, b) => a.min - b.min);
    const none = list.filter((h) => h.min === 0);
    return `${p ? `<p class="sub">${esc(p)}</p>` : ''}<ul class="bullets">
      ${some.map((h) => `<li><b>${h.min}″</b> · ${esc(h.ride)}${h.call ? ` · ${esc(h.call)}` : ''}</li>`).join('')}
      ${none.length ? `<li>no minimum (everyone rides): ${none.map((h) => esc(h.ride)).join(', ')}</li>` : ''}</ul>`;
  }).join('')}</section>`;
}
export function planSheetHTML(plan, done = {}) {
  const days = plan.days.map((d) => `<section class="plan-sec">
      <h3>${esc(d.title || fmtDateLong(d.date))}</h3>
      <p class="sub">${esc(fmtDateLong(d.date))}${d.hours ? ` · ${esc(d.hours)}` : ''}${d.summary ? ` · ${esc(d.summary)}` : ''}</p>
      ${list(d.items.map((it) => rowOf(it, done, null)), { sheet: true })}
      ${d.tips.length ? `<ul class="bullets">${d.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    </section>`).join('');
  const check = plan.checklist.length ? `<section class="plan-sec"><h3>to do</h3><ul>${plan.checklist.map((c) => todoItem(c, done[c.id])).join('')}</ul></section>` : '';
  const tips = plan.tips.length ? `<section class="plan-sec"><h3>tips</h3><ul class="bullets">${plan.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>` : '';
  return `<div class="sheet-inner">
    <header class="sheet-head"><h2 id="plan-sheet-title">${esc(plan.title)}</h2>
      <button type="button" class="icon-btn" id="plan-sheet-close" aria-label="close trip plan">${icon('close', { size: 22 })}</button></header>
    <p class="sub">${esc(planRange(plan))} · ${plan.days.length} ${plan.days.length === 1 ? 'day' : 'days'}</p>
    ${plan.intro ? `<p>${esc(plan.intro)}</p>` : ''}
    ${days}${check}${tips}${heightsHTML(plan.heights)}
    ${plan.source ? `<p class="plan-sec"><a class="text-btn" href="${esc(plan.source)}" target="_blank" rel="noopener">original plan</a></p>` : ''}
  </div>`;
}
export function openPlanSheet(plan = host && host.getPlan(), done = host && host.getDone()) {
  const d = document.getElementById('plan-sheet');
  if (!d || !plan) return;
  d.innerHTML = planSheetHTML(plan, done || {});
  d.querySelector('#plan-sheet-close').addEventListener('click', () => d.close());
  if (!d.open) d.showModal();
  d.querySelector('.sheet-inner').scrollTop = 0;
}
export function initPlanSheet() {
  const d = document.getElementById('plan-sheet');
  if (d) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}

// ---------- toast and confirm ----------
function toast(text) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  setTimeout(() => { if (el.textContent === text) el.hidden = true; }, 9000);
}
function confirmPlan(plan, { replace, onUse }) {
  const d = document.createElement('dialog');
  d.className = 'sheet confirm';
  d.setAttribute('aria-labelledby', 'plan-confirm-h');
  d.innerHTML = `<div class="confirm-inner">
      <h2 id="plan-confirm-h">${replace ? 'replace' : 'add'} “${esc(plan.title)}” ${replace ? 'on' : 'to'} this device?</h2>
      <p class="note tight">${plan.days.length} ${plan.days.length === 1 ? 'day' : 'days'} · ${esc(planRange(plan))}</p>
      <p class="note tight">it stays on this device only.</p>
      <div class="acts"><button class="btn btn-accent" type="button" id="plan-use">${replace ? 'replace plan' : 'add plan'}</button>
        <button class="btn" type="button" id="plan-cancel">not now</button></div>
    </div>`;
  document.body.appendChild(d);
  const close = (fn) => () => { d.close(); d.remove(); fn(); };
  d.querySelector('#plan-use').addEventListener('click', close(onUse));
  d.querySelector('#plan-cancel').addEventListener('click', close(() => {}));
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(() => {})(); });
  d.showModal();
  d.querySelector('#plan-use').focus();
}

/** Shows the confirm sheet for a decoded plan; "add plan" stores it. */
export function offerPlan(plan) {
  if (!host || document.querySelector('dialog.confirm')) return;
  const cur = host.getPlan();
  confirmPlan(plan, { replace: !!cur && cur.id === plan.id, onUse: () => { host.setPlan(plan); toast(`added “${plan.title}”.`); } });
}

/** Call on boot and on hashchange. `#plan=…` is cleared from the address bar at once, then the confirm sheet (or a one-line error) shows. */
export function offerPlanFromHash() {
  if (!String(location.hash).startsWith(PLAN_PREFIX)) return false;
  const payload = location.hash.slice(PLAN_PREFIX.length);
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  decodePlan(payload).then((r) => { if (r.ok) offerPlan(r.plan); else toast(r.error); });
  return true;
}
