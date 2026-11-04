import {
  CONTENT_ERROR_CODES,
  ContentError,
} from '../../src/errors/content-errors.mjs';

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
export const CATEGORIES = Object.freeze(['guide', 'promotion', 'news', 'analysis', 'general']);
export const STATUSES = Object.freeze(['reviewed', 'archived', 'draft']);
export const RISK_LEVELS = Object.freeze(['high', 'medium', 'low']);

export const DEFAULT_CHANNEL = 'web';
export const DEFAULT_CATEGORY = 'general';
export const DEFAULT_STATUS = 'reviewed';
export const DEFAULT_RISK_LEVEL = 'high';

/** Field order used when serializing frontmatter. */
export const FIELD_ORDER = Object.freeze([
  ...REQUIRED_FIELDS,
  ...TRACEABILITY_FIELDS,
]);

/** Unified content error specialized for frontmatter parsing and validation. */
export class FrontmatterError extends ContentError {
  constructor(message, options = {}) {
    super(message, {
      code: CONTENT_ERROR_CODES.INVALID_INPUT,
      ...options,
    });
    this.name = 'FrontmatterError';
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

/**
 * Escape a scalar value so it round-trips cleanly through the project's
 * restricted YAML frontmatter parser.
 * @param {string} value
 * @returns {string}
 */
export function escapeScalar(value) {
  if (typeof value !== 'string') {
    throw new FrontmatterError(`Frontmatter scalar must be a string, got ${typeof value}`);
  }
  if (value === '') return '""';
  // Quote whenever the value could be misparsed as YAML syntax.
  if (/^[\s"'&*!|>%@`\[\]{}#,?:-]|[\s"'#:{}[\],&*!|>%@`]|(?:^|\s)--|\s$/.test(value)
      || /^(?:true|false|null|~|\d+(?:\.\d+)?)$/i.test(value)) {
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`;
  }
  return value;
}

/**
 * Parse a scalar emitted by {@link escapeScalar}.
 * @param {string} raw
 * @returns {string}
 */
export function unescapeScalar(raw) {
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    const inner = raw.slice(1, -1);
    return inner
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  return raw;
}

/**
 * Serialize frontmatter fields plus the body into a complete Markdown document.
 * @param {Record<string, string>} fields
 * @param {string} body raw body (without frontmatter)
 * @returns {string}
 */
export function serializeFrontmatter(fields, body) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new FrontmatterError('Frontmatter fields must be an object');
  }
  if (typeof body !== 'string') {
    throw new FrontmatterError('Article body must be a string');
  }
  const keys = [
    ...FIELD_ORDER.filter((key) => Object.hasOwn(fields, key)),
    ...Object.keys(fields).filter((key) => !FIELD_ORDER.includes(key)),
  ];
  const lines = [FRONTMATTER_DELIMITER];
  for (const key of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      throw new FrontmatterError(`Invalid frontmatter key: ${key}`);
    }
    lines.push(`${key}: ${escapeScalar(fields[key])}`);
  }
  lines.push(FRONTMATTER_DELIMITER);
  return `${lines.join('\n')}\n${body}`;
}

/**
 * Parse a single `key: value` line from a frontmatter block.
 * @param {string} line
 * @returns {{ key: string, value: string } | null}
 */
export function parseFrontmatterLine(line) {
  if (line.trim() === '' || line.trimStart().startsWith('#')) return null;
  const match = /^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
  if (!match) {
    throw new FrontmatterError(`Malformed frontmatter line: ${line}`);
  }
  return { key: match[1], value: unescapeScalar(match[2]) };
}

/**
 * Extract the leading frontmatter block from a Markdown document.
 * Returns null when the document has no frontmatter.
 * @param {string} document
 * @returns {{ fields: Record<string, string>, body: string } | null}
 */
export function parseFrontmatter(document) {
  if (typeof document !== 'string') {
    throw new FrontmatterError('Document must be a string');
  }
  const normalized = document.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!normalized.startsWith(`${FRONTMATTER_DELIMITER}\n`)) return null;

  const lines = normalized.split('\n');
  const closing = lines.indexOf(FRONTMATTER_DELIMITER, 1);
  if (closing === -1) {
    throw new FrontmatterError('Unclosed frontmatter delimiter');
  }

  const fields = {};
  for (const line of lines.slice(1, closing)) {
    const parsed = parseFrontmatterLine(line);
    if (parsed) {
      if (Object.hasOwn(fields, parsed.key)) {
        throw new FrontmatterError(`Duplicate frontmatter key: ${parsed.key}`);
      }
      fields[parsed.key] = parsed.value;
    }
  }
  return { fields, body: lines.slice(closing + 1).join('\n') };
}

/**
 * Validate parsed frontmatter against the v1 contract.
 * @param {Record<string, unknown>} fields
 * @returns {string[]} list of validation errors (empty when valid)
 */
export function validateFrontmatter(fields) {
  const errors = [];
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    return ['Frontmatter must be an object'];
  }
  for (const key of REQUIRED_FIELDS) {
    const value = fields[key];
    if (typeof value !== 'string' || value.trim() === '') {
      errors.push(`Missing or empty required field: ${key}`);
    }
  }
  if (typeof fields.year === 'string' && !/^\d{4}$/.test(fields.year)) {
    errors.push(`Invalid year: ${fields.year}`);
  }
  const enums = { channel: CHANNELS, category: CATEGORIES, status: STATUSES, riskLevel: RISK_LEVELS };
  for (const [key, allowed] of Object.entries(enums)) {
    if (typeof fields[key] === 'string' && !allowed.includes(fields[key])) {
      errors.push(`Invalid ${key} "${fields[key]}"; allowed: ${allowed.join(', ')}`);
    }
  }
  if (typeof fields.canonicalSlug === 'string'
      && !/^[a-z0-9][a-z0-9-]*$/.test(fields.canonicalSlug)) {
    errors.push(`Invalid canonicalSlug: ${fields.canonicalSlug}`);
  }
  return errors;
}

/**
 * Assert that parsed frontmatter satisfies the v1 contract.
 * @param {Record<string, unknown>} fields
 * @returns {void}
 */
export function assertValidFrontmatter(fields) {
  const errors = validateFrontmatter(fields);
  if (errors.length > 0) {
    throw new FrontmatterError(`Invalid frontmatter: ${errors.join('; ')}`);
  }
}
