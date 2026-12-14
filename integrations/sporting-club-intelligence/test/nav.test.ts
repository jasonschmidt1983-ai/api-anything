// Sidebar structure and keyboard rules. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAV_GROUPS, groupOf, isTheme, nextIndex } from '../lib/nav';

test('every page sits in exactly one group', () => {
  const pages = NAV_GROUPS.flatMap((g) => [...g.pages]);
  assert.equal(new Set(pages).size, pages.length);
  assert.equal(pages.length, 10);
  assert.equal(groupOf('Sources'), 'data');
  assert.equal(groupOf('Account Management'), undefined);
});

test('arrow keys wrap, Home and End jump, other keys do nothing', () => {
  assert.equal(nextIndex('ArrowDown', 0, 3), 1);
  assert.equal(nextIndex('ArrowDown', 2, 3), 0);
  assert.equal(nextIndex('ArrowUp', 0, 3), 2);
  assert.equal(nextIndex('Home', 2, 3), 0);
  assert.equal(nextIndex('End', 0, 3), 2);
  assert.equal(nextIndex('Enter', 1, 3), undefined);
  assert.equal(nextIndex('ArrowDown', 0, 0), undefined);
});

test('only known themes are accepted from storage', () => {
  assert.ok(isTheme('navy'));
  assert.ok(isTheme('burgundy'));
  assert.ok(!isTheme('purple'));
  assert.ok(!isTheme(null));
});
