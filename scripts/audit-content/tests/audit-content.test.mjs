import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ContentError,
  CONTENT_ERROR_CODES,
  CONTENT_WARNING_CODES,
} from '../../src/errors/content-errors.mjs';
import {
  LINK_KINDS,
  articleBody,
  checkInternalLinks,
  extractLinks,
  resolveInternalLink,
} from '../../src/content/links/index.mjs';
import {
  bodyFingerprint,
  detectDuplicateContent,
  jaccardSimilarity,
  normalizeTitle,
  suggestSafeRename,
  titleTokens,
} from '../../src/content/dedupe/index.mjs';
import { auditContent, formatTextSummary } from './index.mjs';

const A = 'content/articles/2026/2026甲指南--来源A.md';
const B = 'content/articles/2026/2026乙指南--来源B.md';
const C = 'content/articles/2026/子目录/丙说明--来源A.md';

function makeArticle(relativePath, body) {
  return { relativePath, body };
}

test('resolveInternalLink classifies relative, absolute, fragment, external and unsafe targets', () => {
  const relative = resolveInternalLink('../2026乙指南--来源B.md', A);
  assert.equal(relative.kind, LINK_KINDS.INTERNAL);
  assert.equal(relative.targetPath, B);

  const absolute = resolveInternalLink('/content/articles/2026/2026乙指南--来源B.md?q=1#top', A);
  assert.equal(absolute.kind, LINK_KINDS.INTERNAL);
  assert.equal(absolute.targetPath, B);
  assert.equal(absolute.query, 'q=1');
  assert.equal(absolute.anchor, 'top');

  assert.equal(resolveInternalLink('#section', A).kind, LINK_KINDS.FRAGMENT);
  assert.equal(resolveInternalLink('https://example.com/page', A).kind, LINK_KINDS.EXTERNAL);
  assert.equal(resolveInternalLink('//example.com/page', A).kind, LINK_KINDS.EXTERNAL);
  assert.match(resolveInternalLink('javascript:alert(1)', A).reason, /Unsafe link scheme/);
  assert.equal(resolveInternalLink('../../../etc/passwd', A).kind, LINK_KINDS.INVALID);
  assert.equal(resolveInternalLink('', A).kind, LINK_KINDS.INVALID);
  assert.equal(resolveInternalLink(null, A).kind, LINK_KINDS.INVALID);
});

test('extractLinks tracks line numbers and ignores fenced code blocks', () => {
  const body = [
    'Intro [good](../2026乙指南--来源B.md)',
    '```markdown',
    '[ignored](../missing--来源B.md)',
    '```',
    '<img src="/content/articles/2026/2026乙指南--来源B.md">',
    '[bad](javascript:alert(1))',
  ].join('\n');
  const links = extractLinks(body, A);
  assert.equal(links.length, 3);
  assert.deepEqual(links.map((link) => link.line), [1, 5, 6]);
  assert.equal(links[0].targetPath, B);
  assert.equal(links[1].isImage, true);
  assert.equal(links[2].kind, LINK_KINDS.INVALID);
});

test('checkInternalLinks reports broken and invalid links with exact locations', () => {
  const articles = [
    makeArticle(A, '[valid](../2026乙指南--来源B.md) [missing](../不存在--来源A.md)\n[bad](file:///etc/passwd)'),
    makeArticle(B, 'no links here'),
  ];
  const result = checkInternalLinks(articles);
  assert.equal(result.summary.total, 3);
  assert.equal(result.summary.validInternal, 1);
  assert.equal(result.summary.broken, 1);
  assert.equal(result.summary.invalid, 1);
  assert.equal(result.broken[0].code, CONTENT_ERROR_CODES.BROKEN_INTERNAL_LINK);
  assert.equal(result.broken[0].line, 1);
  assert.equal(result.invalid[0].code, CONTENT_ERROR_CODES.INVALID_LINK_TARGET);
  assert.equal(result.invalid[0].line, 2);
});
