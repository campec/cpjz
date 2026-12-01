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
