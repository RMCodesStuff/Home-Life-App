// Settings → trip plan: what is on this device, its link, remove, and pasting one in.
import { esc } from './render.js';
import { PLAN_PREFIX, encodePlan, parsePlanInput, planRange, planStops } from './plan.js';
import { host, offerPlan, openPlanSheet } from './planui.js';
import { card, live, note, sayLine, say, copyText } from './settings-base.js';

export const plan = {
  title: 'trip plan',
  html: () => `${live('plan')}${card(`<label class="lbl" for="plan-paste">paste a plan link</label>
    <div class="inline"><input type="text" id="plan-paste" data-k="paste" placeholder="link or code" autocomplete="off" spellcheck="false"><button type="button" class="btn" data-act="add" data-k="add">add</button></div>${sayLine('paste')}
    ${note("today's stops and live waits on park days. a plan stays on the device you add it to.")}`)}`,
  live: {
    plan: (c) => {
      const p = host && host.getPlan();
      if (!p) return card('<p>no plan on this device.</p>');
      return card(`<p>${esc(p.title)}</p><p class="note">${esc(planRange(p))} · ${planStops(p)} stops</p>
        <div class="acts"><button type="button" class="btn btn-accent" data-act="copy" data-k="copy">copy link</button><button type="button" class="btn" data-act="show" data-k="show">show plan</button></div>
        ${sayLine('copy')}<button type="button" class="text-btn" data-act="remove" data-k="remove">${c.memo.armed ? 'tap again to remove' : 'remove plan'}</button>`);
    },
  },
  async click(b, c) {
    const act = b.dataset.act;
    const p = host && host.getPlan();
    if (act === 'add') {
      const field = c.root.querySelector('#plan-paste');
      const r = await parsePlanInput(field.value);
      if (!r.ok) { say(c.root, 'paste', r.error, true); return; }
      say(c.root, 'paste', '');
      offerPlan(r.plan);
      field.value = '';
    } else if (!p) c.repaint(true);
    else if (act === 'show') openPlanSheet();
    else if (act === 'copy') {
      const link = `${location.origin}${location.pathname}${PLAN_PREFIX}${await encodePlan(p)}`;
      await copyText(link, { root: c.root, name: 'copy', near: b.parentElement, ok: 'copied. open it on the other device.' });
    } else if (act === 'remove') {
      if (c.memo.armed) { clearTimeout(c.memo.armed); c.memo.armed = null; host.removePlan(); }
      else c.memo.armed = setTimeout(() => { c.memo.armed = null; c.repaint(); }, 4000);
      c.repaint(true);
    }
  },
  keydown(e, c) {
    if (e.key === 'Enter' && e.target.id === 'plan-paste') { e.preventDefault(); this.click(c.root.querySelector('[data-act="add"]'), c); }
  },
};
