import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RELEASE_MANIFEST_PATH = fileURLToPath(
  new URL('../../release/release-manifest.json', import.meta.url),
);

function withDocumentTitle(indexHtml, documentTitle) {
  return indexHtml.replace(/(<title>)[^<]*(<\/title>)/i, `$1${documentTitle}$2`);
}

/**
 * @param {{ distDir: string, manifest: { routes: Array<{ path: string, documentTitle: string }> } }} options
 * @returns {Promise<void>}
 */
export async function createPagesEntrypoints({ distDir, manifest }) {
  const root = path.resolve(distDir);
  const indexHtml = await readFile(path.join(root, 'index.html'), 'utf8');
  const knownRoutes = manifest.routes.filter((route) => route.path !== '/');

  await writeFile(path.join(root, '404.html'), indexHtml);

  for (const route of knownRoutes) {
    const entrypoint = path.join(root, route.path.slice(1), 'index.html');
    await mkdir(path.dirname(entrypoint), { recursive: true });
    await writeFile(entrypoint, withDocumentTitle(indexHtml, route.documentTitle));
  }
}

async function runCli() {
  const [distDir = 'dist', ...unexpectedArguments] = process.argv.slice(2);
  if (unexpectedArguments.length > 0) {
    throw new Error('Uso: node scripts/release/create-pages-entrypoints.mjs [diretório-dist]');
  }

  const manifest = JSON.parse(await readFile(RELEASE_MANIFEST_PATH, 'utf8'));
  await createPagesEntrypoints({ distDir, manifest });
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  runCli().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
