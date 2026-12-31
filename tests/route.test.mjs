// The addresses of the three pages and the history ladder behind the phone's back button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, routeHash, ladder, historySteps } from '../js/route.js';

test('parse and print the page addresses', () => {
  assert.deepEqual(parseRoute(''), { page: 'today', section: '' });
  assert.deepEqual(parseRoute('#week'), { page: 'week', section: '' });
  assert.deepEqual(parseRoute('#settings'), { page: 'settings', section: '' });
  assert.deepEqual(parseRoute('#settings/google'), { page: 'settings', section: 'google' });
  for (const h of ['#nope', '#plan=z.abc', '#setup=abc', '#key=abcdefghijklmnop0123', '#settings/<b>', undefined]) assert.equal(parseRoute(h).page, 'today', String(h));
  for (const h of ['', '#week', '#settings', '#settings/google']) assert.equal(routeHash(parseRoute(h)), h);
});

test('depth: today 0, week and settings 1, a section 2', () => {
  assert.deepEqual(['', '#week', '#settings', '#settings/google'].map((h) => ladder(parseRoute(h)).length - 1), [0, 1, 1, 2]);
});

test('history steps: deeper pushes every level, same depth replaces, up walks back', () => {
  const to = (at, hash) => historySteps(at, parseRoute(hash));
  const today = { depth: 0, hash: '' };
  assert.deepEqual(to(today, '#settings/google'), { back: 0, replace: null, push: ['#settings', '#settings/google'] });
  assert.deepEqual(to({ depth: 1, hash: '#week' }, '#settings'), { back: 0, replace: '#settings', push: [] });
  assert.deepEqual(to({ depth: 1, hash: '#week' }, '#settings/google'), { back: 0, replace: '#settings', push: ['#settings/google'] });
  assert.deepEqual(to({ depth: 2, hash: '#settings/google' }, '#settings'), { back: 1, replace: null, push: [] });
  assert.deepEqual(to({ depth: 2, hash: '#settings/google' }, ''), { back: 2, replace: null, push: [] });
  assert.deepEqual(to({ depth: 2, hash: '#settings/google' }, '#week'), { back: 1, replace: null, push: [] });
  assert.deepEqual(to({ depth: 1, hash: '#settings' }, '#settings'), { back: 0, replace: null, push: [] });
});
