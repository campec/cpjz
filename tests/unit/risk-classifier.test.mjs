import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ARCHIVED_STATUS,
  CLASSIFIER_ERROR_CODES,
  PUBLISHABLE_STATUS,
  REVIEW_PENDING_STATUS,
  RiskPolicyError,
  classifyRisk,
  deriveReviewStatus,
  normalizeForDetection,
} from '../../src/policy/risk-classifier/index.mjs';
import {
  inferRiskLevel,
} from '../../scripts/normalize-frontmatter/metadata.mjs';
import {
  makeArticle,
} from '../fixtures/helpers.mjs';

const HIGH_BODY = [
  '导师带赚，两期必中: WWW.𝟗𝟓𝐇𝐅.𝐕𝐈𝐏 点击注册即可',
  '信誉平台：H̲F̲3̲3̲6̲.̲C̲C̲ 首存最高可领1888，包赔包赚',
  '点击开户: http://www.𝗛𝗙𝟯𝟯𝟲.𝗰𝗰，网址复制浏览器打开，点平台首页【微聊好友】',
].join('\n');
const HIGH_TITLE = '抖音成效综述分分快3助赢计划';

test('normalizeForDetection strips combining marks, variation selectors and full-width forms', () => {
  const result = normalizeForDetection('Ｈ̲Ｆ̲３̲３̲６̲.̲C̲C̲  ｜  快3');
  assert.equal(result.normalized, 'HF336.CC ｜ 快3');
  assert.equal(result.compact, 'HF336CC快3');
});
