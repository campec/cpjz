import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONTENT_ERROR_CODES,
  ContentWarning,
} from '../../src/errors/content-errors.mjs';
import {
  bodyFingerprint,
  detectDuplicateContent,
  jaccardSimilarity,
  suggestSafeRename,
  titleTokens,
} from '../../src/content/dedupe/index.mjs';
import {
  makeArticle,
} from '../fixtures/helpers.mjs';

const A = 'content/articles/2026/2026 抖音内容手册快3大小倍投计划--经济观察.md';
const B = 'content/articles/2026/2026 抖音内容手册幸运快3导师一对一计划--浠水财经.md';
const C = 'content/articles/2026/2026 抖音权威简报幸运快3带赚导师--量子前沿.md';
const D = 'content/articles/2026/2026 年度科普龙虎榜快3大小单双计划技术--蓝海财经.md';

const TEMPLATE_BODY = [
  '导师带赚，两期必中：点击注册即可',
  '信誉平台：HF336.CC 首存最高可领1888',
  '网址复制浏览器打开，点平台首页【微聊好友】老师会一对一为您服务！',
  '更新时间：2026年09月06日15时28分20秒',
].join('\n');

test('titleTokens and jaccardSimilarity are invariant to punctuation and casing', () => {
  assert.deepEqual(titleTokens('2026 抖音内容手册：快3 计划'), titleTokens('抖音内容手册快3计划'));
  assert.equal(jaccardSimilarity(['a', 'b'], ['a', 'b']), 1);
  assert.equal(jaccardSimilarity([], []), 1);
  assert.ok(jaccardSimilarity(['快3', '计划', '导师'], ['快3', '计划', '带赚']) > 0);
});

test('bodyFingerprint normalizes whitespace, emoji and punctuation', () => {
  assert.equal(bodyFingerprint('导师带赚，两期必中 📢'), bodyFingerprint('导师带赚 两期必中'));
  assert.notEqual(bodyFingerprint('正文A'), bodyFingerprint('正文B'));
});

test('detectDuplicateContent reports exact duplicate titles and safe rename suggestions', () => {
  const articles = [
    makeArticle(A, '正文A', { title: '重复标题：快3指南' }),
    makeArticle(B, '正文B', { title: '重复标题：快3指南' }),
    makeArticle(C, '正文C', { title: '独立标题' }),
  ];
  const result = detectDuplicateContent(articles);
  assert.equal(result.summary.exactTitlePairs, 1);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].code, CONTENT_ERROR_CODES.DUPLICATE_TITLE);
  assert.equal(result.renameSuggestions.length, 1);
  assert.equal(result.renameSuggestions[0].from, B);
  assert.ok(result.renameSuggestions[0].to.endsWith('.md'));
  assert.notEqual(result.renameSuggestions[0].to, B);
});

test('detectDuplicateContent emits non-fatal near-duplicate warnings for repeated prefixes', () => {
  const articles = [
    makeArticle(A, '内容A', { title: '抖音内容手册快3大小倍投计划' }),
    makeArticle(B, '内容B', { title: '抖音内容手册幸运快3导师一对一计划' }),
    makeArticle(C, '内容C', { title: '抖音权威简报幸运快3带赚导师' }),
  ];
  const result = detectDuplicateContent(articles);
  assert.ok(result.summary.nearTitlePairs >= 1);
  assert.ok(result.warnings.some((warning) => warning instanceof ContentWarning
    || warning.code === CONTENT_ERROR_CODES.NEAR_DUPLICATE_TITLE));
});

test('detectDuplicateContent detects same-source template batches', () => {
  const base = 'content/articles/2026/2026';
  const articles = [
    makeArticle(`${base} 抖音内容手册快3大小倍投计划--经济观察.md`, TEMPLATE_BODY),
    makeArticle(`${base} 抖音权威简报幸运快3带赚导师--量子前沿.md`, TEMPLATE_BODY),
    makeArticle(`${base} 年度科普龙虎榜快3大小单双计划技术--蓝海财经.md`, TEMPLATE_BODY),
    makeArticle(D, '完全不同的正文内容'),
  ];
  const result = detectDuplicateContent(articles);
  assert.ok(result.summary.templateBatches >= 1);
  assert.ok(result.summary.templateMembers >= 3);
  assert.ok(result.warnings.some((warning) => warning.code === CONTENT_ERROR_CODES.DUPLICATE_TEMPLATE_BATCH));
});

test('detectDuplicateContent validates threshold options', () => {
  assert.throws(() => detectDuplicateContent(null), TypeError);
  assert.throws(() => detectDuplicateContent([], { nearTitleThreshold: -0.1 }), TypeError);
  assert.throws(() => detectDuplicateContent([], { templateSimilarityThreshold: 1.5 }), TypeError);
  assert.throws(() => detectDuplicateContent([], { nearTitleThreshold: Number.NaN }), TypeError);
});

test('suggestSafeRename avoids reserved paths and clamps attempted suffixes', () => {
  const first = suggestSafeRename(A, [B]);
  assert.equal(first.to, A.replace(/\.md$/, '--revised.md'));
  const second = suggestSafeRename(A, [B, first.to]);
  assert.equal(second.to, A.replace(/\.md$/, '--revised-2.md'));
  const custom = suggestSafeRename(A, [], { suffix: '中文 名称' });
  assert.equal(custom.to, A.replace(/\.md$/, '--中文-名称.md'));
  assert.throws(
    () => suggestSafeRename(A, [], { maxAttempts: 1 }),
    (error) => error.code === CONTENT_ERROR_CODES.UNSAFE_RENAME,
  );
  assert.throws(() => suggestSafeRename('../outside.md', []), (error) => (
    error.code === CONTENT_ERROR_CODES.PATH_TRAVERSAL
  ));
});
