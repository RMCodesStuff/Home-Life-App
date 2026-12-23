#!/usr/bin/env node
// Writes the Android widget's vector icons from js/icons.js, so the app and the widget draw the same line art.
//   node tools/build-widget-icons.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { icon } from '../js/icons.js';

const OUT = fileURLToPath(new URL('../android/app/src/main/res/drawable/', import.meta.url));
const WEATHER = ['sun', 'moon', 'partly-day', 'partly-night', 'cloud', 'fog', 'drizzle', 'rain', 'snow', 'sleet', 'thunder'];
const ICONS = [...WEATHER.map((n) => [n, `wx_${n.replace(/-/g, '_')}`, 'accent']), ['refresh', 'ic_refresh', 'muted']];

const attrs = (s) => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
// vector drawables only have paths, so a circle becomes two half arcs
const circle = ({ cx, cy, r }) => `M${+cx - +r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

function paths(name) {
  const body = icon(name).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  return [...body.matchAll(/<(\w+)([^>]*?)\/?>/g)].map(([, tag, rest]) => {
    const a = attrs(rest);
    if (tag === 'path') return a.d;
    if (tag === 'circle') return circle(a);
    throw new Error(`${name}: <${tag}> is not supported`);
  });
}

for (const [name, file, color] of ICONS) {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<!-- generated from js/icons.js by tools/build-widget-icons.mjs; do not edit -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
${paths(name).map((d) => `    <path
        android:pathData="${d}"
        android:strokeColor="@color/${color}"
        android:strokeWidth="1.6"
        android:strokeLineCap="round"
        android:strokeLineJoin="round" />`).join('\n')}
</vector>
`;
  fs.writeFileSync(`${OUT}${file}.xml`, xml);
  console.log(`android/app/src/main/res/drawable/${file}.xml`);
}
