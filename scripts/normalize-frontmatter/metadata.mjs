import { computeSha256 } from '../generate-manifest/article-meta.mjs';
import {
  DEFAULT_CATEGORY,
  DEFAULT_RISK_LEVEL,
  DEFAULT_STATUS,
  FRONTMATTER_VERSION,
  FrontmatterError,
  assertValidFrontmatter,
  parseFrontmatter,
  serializeFrontmatter,
} from './schema.mjs';
import {
  buildCanonicalSlug,
  detectTitleCollisions,
  parseArticleFilename,
  titleComparisonKey,
} from './filename-parser.mjs';

/** High-risk gambling / cashback solicitation signals in article bodies. */
export const HIGH_RISK_SIGNALS = Object.freeze([
  /导师带赚/,
  /必中/,
  /包赔/,
  /回本/,
  /注册即送|首存|存款3送/,
  /返利|返佣/,
  /赔率/,
  /彩票|购彩|投注|计划群/,
  /快3/,
]);

/** Medium-risk commercial promotion signals. */
export const MEDIUM_RISK_SIGNALS = Object.freeze([
  /点击注册|点击开户|官网[:：]/,
  /app下载|平台入口|邀请码/,
  /推广|广告|优惠/,
]);

/**
 * Classify compliance risk from the raw article body.
 * Presence of gambling/return-guarantee claims always yields `high`.
 * @param {string} body
 * @returns {'high' | 'medium' | 'low'}
 */
export function inferRiskLevel(body) {
  if (typeof body !== 'string') {
    throw new FrontmatterError('Article body must be a string');
  }
  const score = HIGH_RISK_SIGNALS.reduce(
    (total, pattern) => total + (pattern.test(body) ? 1 : 0), 0,
  );
  if (score >= 2 || HIGH_RISK_SIGNALS.some((p, i) => i < 3 && p.test(body))) return 'high';
  if (score === 1 || MEDIUM_RISK_SIGNALS.some((pattern) => pattern.test(body))) return 'medium';
  return 'low';
}

/**
 * Classify the content category from title and body signals.
 * @param {string} title normalized title
 * @param {string} body raw body
 * @returns {'guide' | 'promotion' | 'news' | 'analysis' | 'general'}
 */
export function inferCategory(title, body) {
  if (typeof title !== 'string' || typeof body !== 'string') {
    throw new FrontmatterError('Title and body must be strings');
  }
  if (/指南|手册|课堂|入门|说明|教程|问答|技巧|方法|解读|科普/.test(title)) return 'guide';
  if (/简报|通报|报道|速报|资讯|要闻|动态|榜单|排行|龙虎榜|名单|公示|周报/.test(title)) return 'news';
  if (/分析|观察|评测|测评|盘点|剖析|溯源|研判|综述|衡测|解读|透视/.test(title)) return 'analysis';
  if (/导师|带赚|包赔|回本|必中|官网|app|平台|注册|下载|邀请码|开户/i.test(title)
      || /点击注册|点击开户|存款送|返利/i.test(body)) {
    return 'promotion';
  }
  return DEFAULT_CATEGORY;
}

/**
 * Derive the complete frontmatter field set for one article.
 * @param {{ relativePath: string, bytes: Buffer, collisions?: Map<string, string> }} input
 * @returns {Record<string, string>}
 */
