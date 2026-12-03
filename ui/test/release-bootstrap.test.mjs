import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readTestCredentials } from '../../scripts/lib/test-credentials.mjs';

test('release bootstrap does not insert a known administrator account', async () => {
  const sql = await readFile(new URL('../../database.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /INSERT\s+(?:IGNORE\s+)?INTO\s+`?user`?\s*\(/i);
});

test('integration credentials must be explicitly provided', () => {
  assert.throws(() => readTestCredentials({}), /METUBE_TEST_USERNAME/);
  assert.throws(() => readTestCredentials({ METUBE_TEST_USERNAME: 'test' }), /METUBE_TEST_PASSWORD/);
  assert.throws(() => readTestCredentials({ METUBE_TEST_USERNAME: ' ', METUBE_TEST_PASSWORD: 'test-value' }));
});

test('integration credential values are preserved without logging', () => {
  assert.deepEqual(readTestCredentials({ METUBE_TEST_USERNAME: 'test', METUBE_TEST_PASSWORD: ' test value ' }), ['test', ' test value ']);
});

test('integration scripts remain syntactically valid without launching a browser or server', async () => {
  const scripts = new URL('../../scripts/', import.meta.url);
  const names = (await readdir(scripts)).filter(name => name.endsWith('.mjs')).sort();
  assert.ok(names.length > 0);
  for (const name of names) {
    execFileSync(process.execPath, ['--check', fileURLToPath(new URL(name, scripts))], { stdio: 'pipe' });
  }
});
