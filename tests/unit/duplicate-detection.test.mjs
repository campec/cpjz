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
