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
