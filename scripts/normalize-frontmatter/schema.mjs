/**
 * Frontmatter contract v1 for corpus articles.
 *
 * Every article file starts with a YAML-compatible frontmatter block delimited
 * by `---` lines. The keys below are mandatory; unknown keys are preserved by
 * the normalizer but must not be relied upon by consumers.
 *
 *   title          Normalized human-readable title (WHITESPACE normalized)
 *   year           Four-digit publication year string matching its directory
 *   source         Publisher / outlet parsed from the `--<source>` suffix
 *   channel        Distribution channel inferred from title prefix (see CHANNELS)
 *   category       Content class inferred from title/body signals (see CATEGORIES)
 *   status         Lifecycle state (see STATUSES)
 *   riskLevel      Compliance risk classification (see RISK_LEVELS)
 *   canonicalSlug  Stable, collision-free identifier derived from title + year + source
 *   originalPath   Traceability: original relative path of the raw file
 *   originalTitle  Traceability: raw title before normalization
 *   originalSource Traceability: raw source before normalization
 *   sourceHash     Traceability: SHA-256 of the original raw bytes
 *   frontmatterVersion  Schema version string
 */
export const FRONTMATTER_VERSION = '1.0';
export const FRONTMATTER_DELIMITER = '---';

export const REQUIRED_FIELDS = Object.freeze([
  'title',
  'year',
  'source',
  'channel',
  'category',
  'status',
  'riskLevel',
  'canonicalSlug',
]);

export const TRACEABILITY_FIELDS = Object.freeze([
  'originalPath',
  'originalTitle',
  'originalSource',
  'sourceHash',
  'frontmatterVersion',
]);

export const CHANNELS = Object.freeze(['douyin', 'baidu', 'baijiahao', 'web']);
