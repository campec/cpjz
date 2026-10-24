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
