/**
 * Deterministic risk-rule engine for content compliance.
 *
 * Rules inspect both the normalized article title and body (frontmatter
 * excluded by callers when available). Detection runs on an obfuscation-tolerant
 * projection of the text: Unicode NFKC mapping, removal of combining marks and
 * format characters (e.g. `H̲F̲3̲3̲6̲`), and removal of separators between
 * characters. The original document is never mutated — this module only
 * produces classification evidence.
 */
import { CONTENT_ERROR_CODES, ContentError } from '../../errors/content-errors.mjs';
import { RISK_LEVELS } from '../../../scripts/normalize-frontmatter/schema.mjs';

export const REVIEW_PENDING_STATUS = 'draft';
export const PUBLISHABLE_STATUS = 'reviewed';
export const ARCHIVED_STATUS = 'archived';

export const RISK_WEIGHTS = Object.freeze({ low: 0, medium: 1, high: 3 });
export const REVIEW_REQUIRED_LEVELS = Object.freeze(['high', 'medium']);

export const CLASSIFIER_ERROR_CODES = Object.freeze({
  INVALID_CLASSIFICATION_INPUT: 'INVALID_CLASSIFICATION_INPUT',
  INVALID_RISK_LEVEL: 'INVALID_RISK_LEVEL',
});

/** Error raised for malformed inputs to the risk policy engine. */
export class RiskPolicyError extends ContentError {
  constructor(message, options = {}) {
    super(message, {
      code: CLASSIFIER_ERROR_CODES.INVALID_CLASSIFICATION_INPUT,
      ...options,
    });
    this.name = 'RiskPolicyError';
  }
}

/**
 * Rule catalog. `source` selects the text projection:
 *  - `compact`: NFKC + stripped marks/separators (best for keyword obfuscation)
 *  - `normalized`: NFKC + stripped marks/format chars, whitespace collapsed
 * `field` restricts where the rule applies: 'title', 'body', or 'any'.
 */
export const RISK_RULES = Object.freeze([
  {
    id: 'GAMBLING_TERMS',
    level: 'high',
    field: 'any',
    source: 'compact',
    pattern: /彩票|博彩|购彩|投注|下注|赔率|大小单双|快3|分分彩|私彩|棋牌|捕鱼|赌场|赌博|彩民|开奖结果/,
    description: 'Gambling / lottery terminology',
  },
  {
    id: 'GUARANTEED_WIN',
    level: 'high',
    field: 'any',
    source: 'compact',
    pattern: /必中|稳赚|稳赢|包赢|百分百中|稳赚不赔|必中计划|胜率\d+%|两期必中|期期必中/,
    description: 'Guaranteed-win or win-rate claim',
  },
  {
    id: 'GUARANTEED_COMPENSATION',
    level: 'high',
    field: 'any',
    source: 'compact',
    pattern: /包赔|保赔|全额赔付|包赚包赔|赔付保障/,
    description: 'Loss-compensation / guaranteed return claim',
  },
  {
    id: 'MENTOR_PROFIT_PROMISE',
    level: 'high',
    field: 'any',
    source: 'compact',
    pattern: /导师带赚|带赚钱|带赚|回本|回血|翻盘|助赢|轻松上岸|导师计划|老师一对一|精准技巧/,
    description: 'Mentor-led profit or recovery promise',
  },
  {
    id: 'DEPOSIT_INCENTIVE',
    level: 'high',
    field: 'any',
    source: 'compact',
    pattern: /首存|存款\d+送|充值返利|返佣|返利|注册即送|新客专属|开户送|送彩金|存款笔笔赠送/,
    description: 'Deposit bonus or rebate solicitation',
  },
  {
    id: 'GAMBLING_PLATFORM',
    level: 'high',
    field: 'any',
    source: 'compact',
    pattern: /信誉平台|购彩总站|娱乐城|平台首页|官方平台|平台入口|投注平台|计划群|预测群|网站换了吗/,
    description: 'Gambling platform or private group promotion',
  },
  {
    id: 'TITLE_HIGH_RISK',
    level: 'high',
    field: 'title',
    source: 'compact',
    pattern: /必中|包赔|带赚|回本|助赢|稳赢|快3|彩票|博彩/,
    description: 'High-risk expression in article title',
  },
  {
    id: 'EXTERNAL_SOLICITATION',
    level: 'medium',
    field: 'body',
    source: 'compact',
    pattern: /点击注册|点击开户|点击下载|网址复制浏览器打开|微聊好友|加微信|联系客服|一对一为您服务|扫码添加|点击注册即可/,
    description: 'Off-site registration or contact solicitation',
  },
  {
    id: 'EXTERNAL_URL',
    level: 'medium',
    field: 'any',
    source: 'normalized',
    pattern: /(?:https?:\/\/|www\.)[^\s"'<>]*|\b[A-Z0-9]{2,}\.(?:cc|vip|top|xyz|com|net)\b/i,
    description: 'External URL or domain reference',
  },
  {
    id: 'COMMERCIAL_PROMOTION',
    level: 'medium',
    field: 'any',
    source: 'compact',
    pattern: /推广|代理|优惠|免费技巧|稳赢软件|官网|平台软件|app下载|邀请码|广告/,
    description: 'Commercial promotion or software download callout',
  },
]);

/** Clamp matched evidence length so audit reports stay bounded. */
const MAX_EVIDENCE_LENGTH = 60;

/**
 * Produce an obfuscation-tolerant projection of a text for rule matching.
 * @param {string} text
 * @returns {{ normalized: string, compact: string }}
 */
export function normalizeForDetection(text) {
  const normalized = text
    .normalize('NFKC')
    .replace(/[\p{M}\p{Cf}\uFEFF]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const compact = normalized.replace(/[^\p{L}\p{N}]/gu, '');
  return { normalized, compact };
}

function requireText(value, label) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new RiskPolicyError(`${label} must be a string`, { field: label });
  }
  return value;
}

/**
 * Classify an article using the shared risk rule catalog.
 * @param {{ title?: string, body?: string }} input
 * @returns {{
 *   riskLevel: 'high'|'medium'|'low',
 *   score: number,
 *   requiresReview: boolean,
 *   matchedRules: Array<{ id: string, level: 'high'|'medium', field: string, evidence: string, description: string, weight: number }>,
 *   ruleIds: string[],
 * }}
 */
export function classifyRisk(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RiskPolicyError('Classification input must be an object');
  }
  const title = requireText(input.title, 'title');
  const body = requireText(input.body, 'body');
  const fields = {
    title: normalizeForDetection(title),
    body: normalizeForDetection(body),
  };

  const matchedRules = [];
  const seen = new Set();
  const ruleTotals = new Map();
  let score = 0;
  let riskLevel = 'low';

  for (const rule of RISK_RULES) {
    const targets = rule.field === 'any' ? ['title', 'body'] : [rule.field];
    for (const field of targets) {
      const text = fields[field][rule.source];
      const match = rule.pattern.exec(text);
      if (!match) continue;
      const key = `${rule.id}:${field}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const evidence = match[0].slice(0, MAX_EVIDENCE_LENGTH);
      matchedRules.push({
        id: rule.id,
        level: rule.level,
        field,
        evidence,
        description: rule.description,
        weight: RISK_WEIGHTS[rule.level],
      });
      score += RISK_WEIGHTS[rule.level];
      if (rule.level === 'high'
          || (riskLevel === 'low' && rule.level === 'medium')) {
        riskLevel = rule.level === 'high' ? 'high' : 'medium';
      }
    }
  }

  return {
    riskLevel,
    score,
    requiresReview: REVIEW_REQUIRED_LEVELS.includes(riskLevel),
    matchedRules,
    ruleIds: matchedRules.map((rule) => rule.id),
  };
}

/**
 * Derive the review status for a given risk level.
 *
 * High and medium risk always stay `draft` until a human explicitly approves
 * them; low risk defaults to `reviewed` unless the caller marks it as an
 * explicitly unreviewed draft.
 * @param {'high'|'medium'|'low'} riskLevel
 * @param {{ status?: string }} [options]
 * @returns {'draft'|'reviewed'|'archived'}
 */
export function deriveReviewStatus(riskLevel, options = {}) {
  if (!RISK_LEVELS.includes(riskLevel)) {
    throw new RiskPolicyError(`Invalid riskLevel "${String(riskLevel)}"`, {
      code: CLASSIFIER_ERROR_CODES.INVALID_RISK_LEVEL,
      field: 'riskLevel',
    });
  }
  if (options?.status === ARCHIVED_STATUS) return ARCHIVED_STATUS;
  if (REVIEW_REQUIRED_LEVELS.includes(riskLevel)) return REVIEW_PENDING_STATUS;
  if (options?.status === REVIEW_PENDING_STATUS) return REVIEW_PENDING_STATUS;
  return PUBLISHABLE_STATUS;
}
