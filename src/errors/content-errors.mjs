/**
 * Unified error taxonomy and process exit codes for the content pipeline.
 *
 * Every validation failure carries a stable machine-readable `code`, the
 * offending `filePath`, a 1-based `line`, and an `exitCode` suitable for CLI
 * consumers. Errors are formatted as `path:line: [CODE] message` so that
 * editors and CI logs can jump directly to the problem.
 */
export const CONTENT_ERROR_CODES = Object.freeze({
  INVALID_UTF8: 'INVALID_UTF8',
  PATH_TRAVERSAL: 'PATH_TRAVERSAL',
  MISSING_FRONTMATTER: 'MISSING_FRONTMATTER',
  UNCLOSED_FRONTMATTER: 'UNCLOSED_FRONTMATTER',
  INVALID_FRONTMATTER_LINE: 'INVALID_FRONTMATTER_LINE',
  DUPLICATE_FRONTMATTER_KEY: 'DUPLICATE_FRONTMATTER_KEY',
  MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',
  INVALID_ENUM_VALUE: 'INVALID_ENUM_VALUE',
  INVALID_YEAR: 'INVALID_YEAR',
  INVALID_CANONICAL_SLUG: 'INVALID_CANONICAL_SLUG',
  DUPLICATE_CANONICAL_SLUG: 'DUPLICATE_CANONICAL_SLUG',
  EMPTY_BODY: 'EMPTY_BODY',
  EMPTY_CORPUS: 'EMPTY_CORPUS',
  UNREADABLE_FILE: 'UNREADABLE_FILE',
  INVALID_ROOT: 'INVALID_ROOT',
  MISSING_ARTICLES_DIR: 'MISSING_ARTICLES_DIR',
  INVALID_INPUT: 'INVALID_INPUT',
});

export const CONTENT_EXIT_CODES = Object.freeze({
  OK: 0,
  VALIDATION_FAILED: 1,
  INPUT_ERROR: 2,
  IO_ERROR: 3,
});
