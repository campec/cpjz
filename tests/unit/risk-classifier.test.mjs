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

test('classifyRisk assigns high level for obfuscated gambling and guaranteed-win content', () => {
  const result = classifyRisk({ title: HIGH_TITLE, body: HIGH_BODY });
  assert.equal(result.riskLevel, 'high');
  assert.equal(result.requiresReview, true);
  assert.ok(result.score >= 3);
  assert.ok(result.ruleIds.includes('GAMBLING_TERMS'));
  assert.ok(result.ruleIds.includes('GUARANTEED_WIN'));
  assert.ok(result.ruleIds.includes('DEPOSIT_INCENTIVE'));
  assert.ok(result.ruleIds.includes('EXTERNAL_SOLICITATION'));
  for (const rule of result.matchedRules) {
    assert.ok(rule.evidence.length <= 60);
  }
  assert.equal(result.ruleIds.length, new Set(result.ruleIds).size);
});

test('classifyRisk assigns medium for solicitation without gambling claims', () => {
  const result = classifyRisk({ title: '普通使用说明', body: '欢迎点击注册或联系客服了解更多' });
  assert.equal(result.riskLevel, 'medium');
  assert.equal(result.requiresReview, true);
  assert.ok(result.ruleIds.includes('EXTERNAL_SOLICITATION'));
  assert.equal(result.ruleIds.includes('GAMBLING_TERMS'), false);
});

test('classifyRisk assigns low for neutral content and handles missing fields', () => {
  const clean = classifyRisk({ title: '年度科普说明', body: '本文仅介绍基础概念与参考资料。' });
  assert.equal(clean.riskLevel, 'low');
  assert.equal(clean.requiresReview, false);
  assert.equal(clean.score, 0);
  assert.deepEqual(clean.ruleIds, []);
  assert.equal(classifyRisk().riskLevel, 'low');
  assert.equal(classifyRisk({ title: '仅标题', body: null }).riskLevel, 'low');
  assert.throws(() => classifyRisk({ title: 123 }), RiskPolicyError);
  assert.throws(() => classifyRisk({ body: [] }), RiskPolicyError);
});

test('deriveReviewStatus enforces review policy and archived override', () => {
  assert.equal(deriveReviewStatus('high'), REVIEW_PENDING_STATUS);
  assert.equal(deriveReviewStatus('medium'), REVIEW_PENDING_STATUS);
  assert.equal(deriveReviewStatus('low'), PUBLISHABLE_STATUS);
  assert.equal(deriveReviewStatus('low', { status: REVIEW_PENDING_STATUS }), REVIEW_PENDING_STATUS);
  assert.equal(deriveReviewStatus('high', { status: ARCHIVED_STATUS }), ARCHIVED_STATUS);
  assert.throws(() => deriveReviewStatus('critical'), (error) => (
    error instanceof RiskPolicyError && error.code === CLASSIFIER_ERROR_CODES.INVALID_RISK_LEVEL
  ));
});

test('legacy inferRiskLevel agrees on high-risk corpus fixtures', () => {
  const article = makeArticle(
    'content/articles/2026/2026 抖音内容手册快3大小倍投计划--经济观察.md',
    HIGH_BODY,
  );
  assert.equal(inferRiskLevel(article.bytes.toString('utf8')), 'high');
});
