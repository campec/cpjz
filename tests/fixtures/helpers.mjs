import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeFrontmatter } from '../../scripts/normalize-frontmatter/schema.mjs';
import { buildFrontmatter } from '../../scripts/normalize-frontmatter/metadata.mjs';
import { buildCanonicalSlug, parseArticleFilename } from '../../scripts/normalize-frontmatter/filename-parser.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const FIXTURE_ROOT = HERE;
export const FILENAME_FIXTURE_DIR = path.join(HERE, 'filenames');
export const ARTIFACT_FIXTURE_DIR = path.join(HERE, 'articles');
export const GOLDEN_DIR = path.resolve(HERE, '..', 'golden');
export const REPO_ROOT = path.resolve(HERE, '..', '..');

/** Read a filename fixture verbatim (may contain BOM or unusual punctuation). */
export function readFilenameFixture(name) {
  return fs.readFileSync(path.join(FILENAME_FIXTURE_DIR, name), 'utf8');
}

/** Read a raw-byte fixture verbatim (used for invalid UTF-8 / CRLF / BOM cases). */
export function readArticleFixture(name) {
  return fs.readFileSync(path.join(ARTIFACT_FIXTURE_DIR, name));
}

/** Read a golden JSON file and return the parsed object. */
export function readGolden(name) {
  return JSON.parse(fs.readFileSync(path.join(GOLDEN_DIR, name), 'utf8'));
}

/**
 * Build a deterministic valid article (frontmatter + body) for a corpus fixture.
 * @param {string} relativePath must follow `content/articles/<year>/<title>--<source>.md`
 * @param {string} body
 * @param {Record<string, string>} [overrides]
 * @returns {{ relativePath: string, bytes: Buffer }}
 */
export function makeArticle(relativePath, body = '正文内容', overrides = {}) {
  const meta = parseArticleFilename(relativePath);
  const bytes = Buffer.from(body, 'utf8');
  const fields = {
    ...buildFrontmatter({ relativePath, bytes }),
    canonicalSlug: buildCanonicalSlug(meta, relativePath),
    ...overrides,
  };
  return {
    relativePath,
    bytes: Buffer.from(serializeFrontmatter(fields, body), 'utf8'),
  };
}

/** Create a temporary directory with an automatic cleanup callback. */
export function createTempRoot(prefix = 'cpjz-tests-') {
  const root = fs.mkdtempSync(path.join(requireTempDir(), prefix));
  return {
    root,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

function requireTempDir() {
  // Lazy import avoids needing os at module evaluation time in bundlers.
  return fs.realpathSync(process.env.TMPDIR || process.env.TEMP || '/tmp');
}
