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

test('articleBody strips frontmatter when given raw bytes', () => {
  const bytes = Buffer.from('---\ntitle: 甲\n---\n[link](../2026乙指南--来源B.md)\n', 'utf8');
  assert.equal(articleBody({ relativePath: A, bytes }), '\n[link](../2026乙指南--来源B.md)\n');
  assert.equal(checkInternalLinks([
    { relativePath: A, bytes },
    makeArticle(B, 'body'),
  ]).summary.validInternal, 1);
});

test('title normalization and token similarity handle CJK and punctuation', () => {
  assert.equal(normalizeTitle('2026 抖音指南：快3--来源A'), '2026抖音指南快3来源a');
  assert.deepEqual([...titleTokens('抖音指南')].sort(), ['抖音', '音指', '指南']);
  assert.equal(jaccardSimilarity(new Set(['a', 'b']), new Set(['a', 'b'])), 1);
  assert.equal(jaccardSimilarity(new Set(), new Set(['a'])), 0);
  assert.ok(jaccardSimilarity(titleTokens('抖音权威简报'), titleTokens('抖音权威简报1')) >= 0.75);
});

test('bodyFingerprint ignores volatile URLs and timestamps', () => {
  const base = '导师带赚计划免费技巧，稳定可控，欢迎交流。';
  const a = bodyFingerprint(`${base} 更新时间：2026年09月06日15时28分20秒 https://a.example.com/x`);
  const b = bodyFingerprint(`${base} 更新时间：2026年11月11日08时00分00秒 https://b.example.com/y`);
  assert.ok(a.size > 0);
  assert.equal(jaccardSimilarity(a, b), 1);
});

test('suggestSafeRename avoids existing paths, traversal and collisions', () => {
  const first = suggestSafeRename(A, [B]);
  assert.equal(first.from, A);
  assert.equal(first.to, 'content/articles/2026/2026甲指南--来源A--revised.md');
  const second = suggestSafeRename(A, [B, first.to]);
  assert.equal(second.to, 'content/articles/2026/2026甲指南--来源A--revised-2.md');
  assert.throws(() => suggestSafeRename('../escape.md', []), ContentError);
  assert.throws(
    () => suggestSafeRename(A, [], { maxAttempts: 1 }),
    (error) => error.code === CONTENT_ERROR_CODES.UNSAFE_RENAME,
  );
});

test('detectDuplicateContent flags exact titles as errors and near titles as warnings', () => {
  const articles = [
    makeArticle(A, 'unique body one'),
    makeArticle(B, 'unique body two'),
    makeArticle('content/articles/2026/2026甲指南--来源C.md', 'unique body three'),
    makeArticle('content/articles/2026/2026甲指南修订--来源A.md', 'unique body four'),
  ];
  const result = detectDuplicateContent(articles, { nearTitleThreshold: 0.7 });
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].code, CONTENT_ERROR_CODES.DUPLICATE_TITLE);
  assert.ok(result.warnings.some((w) => w.code === CONTENT_WARNING_CODES.NEAR_DUPLICATE_TITLE));
  assert.equal(result.renameSuggestions.length, result.duplicateTitles.length + result.nearDuplicateTitles.length);
  const suggested = new Set(result.renameSuggestions.map((item) => item.to));
  assert.equal(suggested.size, result.renameSuggestions.length);
  for (const suggestion of result.renameSuggestions) {
    assert.ok(!articles.some((article) => article.relativePath === suggestion.to));
    assert.ok(suggestion.to.startsWith('content/articles/2026/'));
  }
});

test('detectDuplicateContent detects same-source template batches', () => {
  const template = '导师计划免费技巧，一对一交流，欢迎点击了解，稳定可控，轻松上手。'.repeat(3);
  const articles = [
    makeArticle('content/articles/2026/2026甲解读--同源财经.md', `${template} 更新时间：2026年01月01日`),
    makeArticle('content/articles/2026/2026乙解读--同源财经.md', `${template} 更新时间：2026年02月02日`),
    makeArticle('content/articles/2026/2026丙解读--同源财经.md', `${template} 更新时间：2026年03月03日`),
    makeArticle('content/articles/2026/2026丁解读--其他财经.md', '完全不同的原创正文内容。'),
  ];
  const result = detectDuplicateContent(articles, { nearTitleThreshold: 0.99 });
  assert.equal(result.templateBatches.length, 1);
  assert.equal(result.templateBatches[0].source, '同源财经');
  assert.equal(result.templateBatches[0].members.length, 3);
  assert.equal(result.warnings.filter((w) => w.code === CONTENT_WARNING_CODES.DUPLICATE_TEMPLATE_BATCH).length, 2);
});

test('detectDuplicateContent validates thresholds and array input', () => {
  assert.throws(() => detectDuplicateContent(null), TypeError);
  assert.throws(() => detectDuplicateContent([], { nearTitleThreshold: 1.5 }), TypeError);
  assert.throws(() => detectDuplicateContent([], { templateSimilarityThreshold: -0.1 }), TypeError);
});

test('auditContent writes JSON + text summary and returns failure exit code for broken links', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cpjz-audit-'));
  try {
    const dir = path.join(root, 'content/articles/2026');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '2026甲指南--来源A.md'), '[断链](../不存在--来源B.md)\n', 'utf8');
    fs.writeFileSync(path.join(dir, '2026乙指南--来源B.md'), '[反向](../2026甲指南--来源A.md)\n', 'utf8');

    const result = auditContent(root);
    assert.equal(result.exitCode, 1);
    assert.equal(result.summary.counts.brokenLinks, 1);
    assert.equal(result.summary.counts.validInternal, 1);
    assert.ok(fs.existsSync(result.jsonPath));
    assert.match(fs.readFileSync(result.textPath, 'utf8'), /Broken internal: 1/);
    assert.match(formatTextSummary(result.summary), /Content Link & Duplicate Audit Summary/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('auditContent stays clean when all internal links resolve', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cpjz-audit-clean-'));
  try {
    const dir = path.join(root, 'content/articles/2026');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '2026甲指南--来源A.md'), '[乙](../2026乙指南--来源B.md)\n', 'utf8');
    fs.writeFileSync(path.join(dir, '2026乙指南--来源B.md'), '[官网](https://example.com)\n', 'utf8');
    const result = auditContent(root, { write: false });
    assert.equal(result.exitCode, 0);
    assert.equal(result.summary.counts.fatalErrors, 0);
    assert.equal(result.summary.counts.warnings, 0);
    assert.equal(result.jsonPath, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
