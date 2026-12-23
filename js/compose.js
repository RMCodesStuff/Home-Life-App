// Assembles the page's v3 view models: trip prep and park days (second card), and the home features (rundown, birthdays,
// dinner, workout, phoenix pack). Pure: storage, geocodes and fetched data come in as arguments.
import { diffDays, addMinutes, addDays, dowShort as dowShortOf } from './time.js';
import { modelForDate } from './insights.js';
import { prepTrip, packingList, mergePacking, checklistItems, findConflicts } from './tripprep.js';
import { parkDaysFor, parkView, modelForPark, driveLine, parkTag } from './parks.js';
import { rundownView, birthdayLines } from './briefing.js';
import { mealsForDay, mealNotes } from './meals.js';
import { proposeWorkout } from './workout.js';
import { powerPeakChip, wateringDay, wateringAdvice, dustChip, dustHigh, kidTips, radarWanted } from './phoenix.js';
import { dayByDate as dayOf } from './weather.js';

/**
 * ctx: the app ctx (now, units, model, homeModel, tripModels, travel, events)
 * opts: { target (date the second card is about), today, settings, bridge, home ({lat, lon, name}), coordsFor(loc),
 *         checks(tripId) -> {key: true}, briefingPacking (optional extra items) }
 * -> { park: [parkView], prep: {...}|null, dayConflicts: [text], parkTags: {date: tag} }
 */
export function composeTrip(ctx, opts) {
  const { target, today, settings, bridge, home, coordsFor = () => null, checks = () => ({}), briefingPacking = null } = opts;
  const show = (settings && settings.show) || {};
  const units = ctx.units;
  const parks = bridge && bridge.parks && bridge.parks.ok ? bridge.parks : null;
  const parkTags = {};
  if (parks && show.parks !== false) for (const d of parks.days) if (!parkTags[d.date]) parkTags[d.date] = parkTag(d.name);

  const models = [...Object.values(ctx.tripModels || {}), ctx.homeModel || ctx.model];
  // the date at the park: a park model's own wall clock decides "today" for standby waits
  const park = show.parks === false ? [] : parkDaysFor(parks, target).map((day) => {
    const model = modelForPark(day, models, modelForDate(ctx, day.date));
    return parkView(day, { model, units, today });
  });

  const homeOffset = (ctx.homeModel || ctx.model).offset || 0;
  const tripOffset = (t) => (ctx.tripModels && ctx.tripModels[t.id] ? ctx.tripModels[t.id].offset : null);
  const td = bridge && bridge.tripDrive && bridge.tripDrive.ok ? bridge.tripDrive : null;
  const driveTripId = bridge && bridge.tripReq ? bridge.tripReq.id : '';
  const homeNow = addMinutes(ctx.now, (homeOffset - (ctx.model.offset || 0)) / 60);
  const conflicts = home ? findConflicts({
    events: ctx.events, travel: ctx.travel, home, coordsFor, today, now: homeNow, homeName: home.name || '', homeOffset, tripOffset, tripDrive: td, driveTripId,
  }) : [];
  const dayConflicts = conflicts.filter((c) => c.date === target).map((c) => c.text);

  let prep = null;
  const trip = show.tripPrep === false ? null : prepTrip(ctx.travel, target);
  if (trip) {
    const tripModel = ctx.tripModels && ctx.tripModels[trip.id];
    const parkDates = parks ? [...new Set(parks.days.filter((d) => d.date >= trip.departDate && d.date <= trip.returnDate).map((d) => d.date))] : [];
    const packing = mergePacking(packingList({ model: tripModel, trip, parkDates, units }), briefingPacking);
    const ticks = checks(trip.id) || {};
    const todo = checklistItems(settings && settings.trip && settings.trip.checklist);
    prep = {
      trip,
      drive: td && driveTripId === trip.id ? driveLine(td, units) : '',
      conflicts: conflicts.filter((c) => c.tripId === trip.id).map((c) => c.text),
      packing: packing.map((text) => ({ key: `pack:${text}`, text, done: !!ticks[`pack:${text}`] })),
      todo: todo.map((text) => ({ key: `todo:${text}`, text, done: !!ticks[`todo:${text}`] })),
      // park hours and the drive come from the v3 script; nudge when a connected script is older
      needsUpdate: !!(bridge && bridge.version < 3),
      departsIn: diffDays(trip.departDate, target),
    };
  }
  return { park, prep, dayConflicts, parkTags };
}

// ---------------------------------------------------------------- everything else on the page (v3 home features)

/**
 * The rundown, birthdays, dinner, workout and the Phoenix pack for one render. Pure.
 * opts: { target, today, settings, bridge, meals ({plan, recipes}|null), summary (rack timer summary|null) }
 * -> { rundown, birthdays: [text], dinner: {date, meals, eatBy}|null, thaw, workout, away (overnight), yard, power, dust,
 *      kidTips: [text], radar: bool, fine: {waterNote, dusty} }
 */
export function composeHome(ctx, opts) {
  const { target, today, settings = {}, bridge = null, meals = null, summary = null } = opts;
  const show = settings.show || {};
  const units = ctx.units;
  const tomorrow = addDays(today, 1);
  const home = ctx.homeModel || ctx.model;
  const info = ctx.travel ? ctx.travel.dayInfo(target) : null;
  // away overnight: nothing at home can be done (the day you come home, it can)
  const away = !!(info && info.where === 'away' && info.flag !== 'return');

  const rundown = show.rundown !== false && bridge && bridge.briefing ? rundownView(bridge.briefing, today) : null;
  const birthdays = show.birthdays !== false && bridge && bridge.birthdays ? birthdayLines(bridge.birthdays, today, 2, target).filter((x) => x.date >= target && x.date <= addDays(target, 1)).map((x) => x.text) : [];

  // dinner: the target day's meals; eat-by only for tonight, thaw for tomorrow's dinner (evening)
  let dinner = null;
  let notes = { thaw: '', eatBy: '' };
  if (show.dinner !== false && meals && meals.plan) {
    const m = mealsForDay(meals.plan, meals.recipes, target);
    notes = mealNotes({ plan: meals.plan, recipes: meals.recipes, today, events: ctx.events });
    if (m.breakfast || m.lunch || m.dinner) dinner = { date: target, meals: m, eatBy: target === today ? notes.eatBy : '' };
  }

  // workout for the target day
  let workout = null;
  if (show.workout !== false) {
    const model = modelForDate(ctx, target);
    const parkDay = !!(bridge && bridge.parks && bridge.parks.ok && bridge.parks.days.some((d) => d.date === target)) && show.parks !== false;
    workout = proposeWorkout({
      summary, oura: target === today ? ctx.oura : null, events: ctx.events, hours: model ? model.hours : [], now: target === today ? ctx.now : '',
      today: target, away, parkDay, settings: settings.workout || {}, units,
    });
  }

  // phoenix pack
  const ph = settings.phoenix || {};
  const peak = away ? '' : powerPeakChip({ model: modelForDate(ctx, target), date: target, now: target === today ? ctx.now : '', cfg: ph.power, units });
  const yard = !away && wateringDay(ph.watering, target) ? wateringAdvice(home, target, units) : null;
  const dust = show.dust !== false ? dustChip(ctx.model.aqi) : '';

  const kids = show.kidTips !== false ? kidTips(modelForDate(ctx, target), target, units) : [];
  const radar = show.radar !== false && radarWanted(ctx.model, ctx.now, ctx.model.alerts);
  // fine print: the next watering day's call, and dust in the air-quality note
  let waterNote = null;
  if (ph.watering && ph.watering.enabled && (ph.watering.days || []).length) {
    for (let i = 0; i < 7 && !waterNote; i++) {
      const d = addDays(today, i);
      if (wateringDay(ph.watering, d) && dayOf(home, d)) waterNote = { date: d, advice: wateringAdvice(home, d, units) };
    }
  }
  return {
    rundown, birthdays, dinner, thaw: notes.thaw, workout, away, yard: yard ? yard.line : '', power: peak ? peak.replace(/^power /, '') : '',
    dust: dust.replace(/^dusty: /, 'dusty air, '), kidTips: kids, radar, fine: { waterNote, dusty: show.dust !== false && dustHigh(ctx.model.aqi) },
  };
}

/** The fine print with the home extras: "and dusty" on air quality, and the next watering day's call. Pure. */
export function fineWithHome(fine, hf, today) {
  let out = Array.isArray(fine) ? fine : [];
  if (!hf) return out;
  if (hf.dusty) out = out.map((s) => (s.key === 'aqi' ? { ...s, note: s.note ? `${s.note}, and dusty` : 'dusty' } : s));
  const w = hf.waterNote;
  if (w && w.advice) {
    const when = w.date === today ? '' : `${dowShortOf(w.date)}: `;
    out = [...out, { key: 'water', label: 'watering', value: w.advice.value, note: `${when}${w.advice.note}` }];
  }
  return out;
}
