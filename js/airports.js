// The airport list (data/airports.json, built by tools/build-airports.mjs) and lookups on it.

/** The file's compact rows as objects: {code, city, state, country, lat, lon, large}. */
export function parseAirports(json) {
  return ((json && Array.isArray(json.a) && json.a) || []).map(([code, city, state, country, lat, lon, large]) => ({ code, city, state, country, lat, lon, large: !!large }));
}

let loaded = null;
/** Fetched on first use and kept in memory. Resolves to [] when it can't be read (and tries again next time); never throws. */
export function loadAirports() {
  if (!loaded) {
    loaded = (async () => {
      try {
        const res = await fetch('./data/airports.json');
        const list = res.ok ? parseAirports(await res.json()) : [];
        if (!list.length) loaded = null;
        return list;
      } catch {
        loaded = null;
        return [];
      }
    })();
  }
  return loaded;
}

export const airportByCode = (list, code) => (code && (list || []).find((a) => a.code === code)) || null;

const SHORT = { st: 'saint', ft: 'fort', mt: 'mount' };
/** City names compared without case, accents or punctuation ("St. Louis" = "Saint Louis"). */
export const cityKey = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’.]/g, '')
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => SHORT[w] || w).join(' ');

/**
 * The airport for a city name. Exact names first, else one name being the leading words of the other.
 * Several matches: a code in `prefer`, then large in `country`, large anywhere, medium in `country`, the rest.
 */
export function airportByCity(list, city, { country = '', prefer = [] } = {}) {
  const want = cityKey(city);
  if (!want) return null;
  const keyed = (list || []).map((a) => ({ a, k: cityKey(a.city) })).filter((x) => x.k);
  let hits = keyed.filter((x) => x.k === want);
  if (!hits.length) hits = keyed.filter((x) => x.k.startsWith(`${want} `) || want.startsWith(`${x.k} `));
  const rank = (a) => {
    if (prefer.includes(a.code)) return 0;
    const near = a.country === country;
    if (a.large) return near ? 1 : 2;
    return near ? 3 : 4;
  };
  return hits.map((x) => x.a).sort((a, b) => rank(a) - rank(b))[0] || null;
}
