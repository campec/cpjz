import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FrontmatterError,
} from '../../scripts/normalize-frontmatter/schema.mjs';
import {
  buildCanonicalSlug,
  detectTitleCollisions,
  inferChannel,
  normalizeTitle,
  parseArticleFilename,
  shortHash,
  titleComparisonKey,
} from '../../scripts/normalize-frontmatter/filename-parser.mjs';
import {
  ArticleMetadataError,
  inferYear,
  parseTitleAndSource,
} from '../../scripts/generate-manifest/article-meta.mjs';
import {
  FIXTURE_ROOT,
  readFilenameFixture,
} from '../fixtures/helpers.mjs';

const fixtures = {
  spaces: readFilenameFixture('spaces-and-ascii.md'),
  cjk: readFilenameFixture('cjk-punctuation.md'),
  prefixA: readFilenameFixture('repeated-title-prefix-a.md'),
  prefixB: readFilenameFixture('repeated-title-prefix-b.md'),
  collisionA: readFilenameFixture('exact-collision-a.md'),
  collisionB: readFilenameFixture('exact-collision-b.md'),
  fullWidth: readFilenameFixture('full-width-alnum.md'),
  multiSep: readFilenameFixture('multiple-separators.md'),
  bom: readFilenameFixture('bom-prefix.md'),
};
