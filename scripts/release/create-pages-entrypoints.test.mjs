import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { createPagesEntrypoints } from './create-pages-entrypoints.mjs';

const manifest = {
  routes: [
    {
      path: '/',
      documentTitle: 'Estatística · Bioestatística LACIR',
      availability: 'active',
    },
    {
      path: '/meta-analise',
      documentTitle: 'Meta-análise · Bioestatística LACIR',
      availability: 'coming-soon',
    },
    {
      path: '/variaveis',
      documentTitle: 'Variáveis · Bioestatística LACIR',
      availability: 'coming-soon',
    },
    {
      path: '/mapas',
      documentTitle: 'Mapas · Bioestatística LACIR',
      availability: 'coming-soon',
    },
  ],
};

const builtIndex = [
  '<!doctype html>',
  '<html lang="pt-BR">',
  '<head>',
  '<title>Estatística · Bioestatística LACIR</title>',
  '<link rel="stylesheet" href="/lacirpesquisa/assets/index-abc.css">',
  '<script type="module" src="/lacirpesquisa/assets/index-def.js"></script>',
  '</head>',
  '<body><div id="root"></div></body>',
  '</html>',
].join('\n');

let fixtureDir;

async function readFixture(relativePath) {
  return readFile(path.join(fixtureDir, relativePath), 'utf8');
}

async function collectedHtmlPaths(directory = fixtureDir, relativeDirectory = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = [];

  for (const entry of entries) {
    const relativePath = path.join(relativeDirectory, entry.name);
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      paths.push(...await collectedHtmlPaths(target, relativePath));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      paths.push(relativePath.split(path.sep).join('/'));
    }
  }

  return paths.sort();
}

beforeEach(async () => {
  fixtureDir = await mkdtemp(path.join(tmpdir(), 'lacir-pages-entrypoints-'));
  await mkdir(path.join(fixtureDir, 'assets'));
  await writeFile(path.join(fixtureDir, 'index.html'), builtIndex);
  await writeFile(path.join(fixtureDir, 'assets', 'index-abc.css'), 'body {}');
  await writeFile(path.join(fixtureDir, 'assets', 'index-def.js'), 'console.log("app");');
});

afterEach(async () => {
  await rm(fixtureDir, { recursive: true, force: true });
});

describe('createPagesEntrypoints', () => {
  it('creates every known Pages route entry without rewriting its base-scoped assets', async () => {
    await createPagesEntrypoints({ distDir: fixtureDir, manifest });

    assert.deepEqual(await collectedHtmlPaths(), [
      '404.html',
      'index.html',
      'mapas/index.html',
      'meta-analise/index.html',
      'variaveis/index.html',
    ]);

    const expectedEntries = [
      ['meta-analise/index.html', 'Meta-análise · Bioestatística LACIR'],
      ['variaveis/index.html', 'Variáveis · Bioestatística LACIR'],
      ['mapas/index.html', 'Mapas · Bioestatística LACIR'],
    ];

    for (const [relativePath, documentTitle] of expectedEntries) {
      const entry = await readFixture(relativePath);
      assert.match(entry, new RegExp(`<title>${documentTitle}</title>`));
      assert.match(entry, /href="\/lacirpesquisa\/assets\/index-abc\.css"/);
      assert.match(entry, /src="\/lacirpesquisa\/assets\/index-def\.js"/);
    }

    await assert.rejects(readFixture('lacirpesquisa/index.html'), { code: 'ENOENT' });
    assert.equal(await readFixture('index.html'), builtIndex);
  });

  it('keeps 404.html as the generic application fallback', async () => {
    await createPagesEntrypoints({ distDir: fixtureDir, manifest });

    assert.equal(await readFixture('404.html'), builtIndex);
  });
});
