// Checks public/CHANGELOG.md, which the page parses. Run in this folder: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lines = readFileSync(new URL('public/CHANGELOG.md', import.meta.url), 'utf8').split('\n').filter(Boolean);
const order = version => version.split('.').reduce((total, part) => total * 1000 + Number(part), 0);

test('every line is a release, a known section or an item', () => {
  for (const line of lines) {
    assert.match(line, /^(## \d+\.\d+\.\d+ · \d{4}-\d{2}-\d{2} · .+|### (Features|Bug fixes|Under the hood)|- .+)$/);
  }
});

test('releases are newest first, none twice', () => {
  const versions = lines.filter(line => line.startsWith('## ')).map(line => order(line.split(' ')[1]));
  assert.ok(versions.length > 0);
  for (let i = 1; i < versions.length; i++) assert.ok(versions[i - 1] > versions[i]);
});
