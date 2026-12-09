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
