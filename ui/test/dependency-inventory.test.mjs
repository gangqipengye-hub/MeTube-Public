import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

function tableRows(document, heading) {
  const lines = document.split(/\r?\n/);
  const start = lines.findIndex(line => line.startsWith(heading));
  assert.ok(start >= 0, 'Missing inventory section: ' + heading);
  let end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  if (end < 0) end = lines.length;
  const rows = lines.slice(start + 1, end).filter(line => line.startsWith('|'));
  assert.ok(rows.length >= 2, 'Missing inventory table: ' + heading);
  return rows.slice(2).map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
}

const sortRows = rows => rows.toSorted((a, b) => a.join('\0').localeCompare(b.join('\0')));

test('review inventory includes every direct Maven and locked npm dependency with exact versions and scope', async () => {
  const [pom, lockText, doc, notices] = await Promise.all([
    'pom.xml', 'ui/package-lock.json', 'docs/release/dependency-licenses.md', 'THIRD-PARTY-NOTICES.md'
  ].map(read));
  const propertyBody = pom.match(/<properties>([\s\S]*?)<\/properties>/)?.[1] || '';
  const properties = Object.fromEntries(
    [...propertyBody.matchAll(/<([\w.:-]+)>([^<]*)<\/\1>/g)].map(match => [match[1], match[2].trim()])
  );
  const dependencyBody = pom.match(/<dependencies>([\s\S]*?)<\/dependencies>/)?.[1];
  assert.ok(dependencyBody, 'Missing direct Maven dependencies');
  const maven = [...dependencyBody.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)].map(match => {
    const fields = Object.fromEntries(
      [...match[1].matchAll(/<([\w.:-]+)>([^<]*)<\/\1>/g)].map(field => [field[1], field[2].trim()])
    );
    const version = fields.version.replace(/\$\{([^}]+)\}/g, (_, key) => {
      assert.ok(Object.hasOwn(properties, key), 'Unresolved Maven property: ' + key);
      return properties[key];
    });
    return [fields.groupId, fields.artifactId, version, fields.scope || 'compile'];
  });
  const documentedMaven = tableRows(doc, '## Direct Maven declarations');
  assert.deepEqual(sortRows(documentedMaven.map(row => row.slice(0, 4))), sortRows(maven));
  assert.ok(documentedMaven.every(row => row.length === 5 && row[4]), 'Every Maven row needs license information');
  assert.match(doc, new RegExp('Direct Maven declarations \\(' + maven.length + '\\)'));

  const packages = Object.entries(JSON.parse(lockText).packages).filter(([path]) => path);
  const npm = packages.map(([path, meta]) => {
    assert.equal(typeof meta.license, 'string', 'Review missing lockfile license: ' + path);
    const role = (meta.dev ? 'dev' : 'runtime') + (meta.optional ? '/optional' : '');
    return [path.replace(/^node_modules\//, ''), meta.version, meta.license, role];
  });
  assert.deepEqual(sortRows(tableRows(doc, '## Locked npm packages')), sortRows(npm));
  assert.match(doc, new RegExp('Locked npm packages \\(' + packages.length + ','));
  assert.match(doc, /Universal FOSS Exception 1\.0/);
  assert.match(notices, /Commons Clause/);
});

test('source publication documents the actual MIT grant and separate third-party scope', async () => {
  const [license, doc, notices] = await Promise.all([
    'LICENSE', 'docs/release/dependency-licenses.md', 'THIRD-PARTY-NOTICES.md'
  ].map(read));
  assert.match(license, /^MIT License\r?\n/);
  assert.match(license, /Copyright \(c\) 2026 MeTube contributors/);
  assert.match(license, /Permission is hereby granted, free of charge/);
  assert.match(license, /to use, copy, modify, merge, publish, distribute, sublicense, and\/or sell/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);
  assert.ok(notices.includes('[MIT License](LICENSE)'), 'Notices must link to the actual project license');
  assert.ok(doc.includes('[MIT License](../../LICENSE)'), 'Inventory must link to the actual project license');
  assert.match(notices, /MIT[^。\n]*不替换/);
  assert.match(doc, /本源码仓库不分发这些 JAR/);
  assert.match(doc, /若制作[^。\n]*桌面包/);
  assert.doesNotMatch(doc + '\n' + notices, /No LICENSE file|project license is not yet selected/i);
});

test('retained frontend materials have local complete license texts and attribution links', async () => {
  const notices = await read('THIRD-PARTY-NOTICES.md');
  const mit = /Permission is hereby granted, free of charge[\s\S]*THE SOFTWARE IS PROVIDED "AS IS"/;
  const ofl = /SIL OPEN FONT LICENSE Version 1\.1/i;
  const expected = [
    ['src/main/webapp/static/licenses/react-MIT.txt', mit],
    ['src/main/webapp/static/licenses/react-dom-MIT.txt', mit],
    ['src/main/webapp/static/licenses/scheduler-MIT.txt', mit],
    ['src/main/webapp/static/licenses/three-MIT.txt', mit],
    ['src/main/webapp/static/licenses/hls-LICENSE.txt', /Dailymotion[\s\S]*Copyright \(c\) 2013-2015 Brightcove/],
    ['src/main/webapp/static/licenses/Apache-2.0.txt', /TERMS AND CONDITIONS[\s\S]*END OF TERMS AND CONDITIONS[\s\S]*APPENDIX/],
    ['ui/third-party/react-bits-LICENSE.md', /MIT \+ Commons Clause[\s\S]*as part of an application/],
    ['src/main/webapp/static/licenses/react-bits-LICENSE.md', /MIT \+ Commons Clause[\s\S]*as part of an application/],
    ...['noto-sans-sc', 'noto-serif-sc', 'titan-one', 'jetbrains-mono'].map(family => [
      'src/main/webapp/static/fonts/' + family + '/OFL.txt', ofl
    ])
  ];
  for (const [path, pattern] of expected) {
    assert.ok(notices.includes('(' + path + ')'), 'Missing notice link: ' + path);
    const text = await read(path);
    assert.ok(text.length > 500, 'Incomplete license text: ' + path);
    assert.match(text, pattern, path);
  }
  assert.equal(
    await read('ui/third-party/react-bits-LICENSE.md'),
    await read('src/main/webapp/static/licenses/react-bits-LICENSE.md'),
    'Both retained React Bits license copies must agree'
  );
});
