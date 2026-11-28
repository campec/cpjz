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
  BROKEN_INTERNAL_LINK: 'BROKEN_INTERNAL_LINK',
  INVALID_LINK_TARGET: 'INVALID_LINK_TARGET',
  DUPLICATE_TITLE: 'DUPLICATE_TITLE',
  NEAR_DUPLICATE_TITLE: 'NEAR_DUPLICATE_TITLE',
  DUPLICATE_TEMPLATE_BATCH: 'DUPLICATE_TEMPLATE_BATCH',
  UNSAFE_RENAME: 'UNSAFE_RENAME',
});

/** Non-fatal diagnostic codes produced by the link and duplicate-content audit. */
export const CONTENT_WARNING_CODES = Object.freeze({
  NEAR_DUPLICATE_TITLE: 'NEAR_DUPLICATE_TITLE',
  DUPLICATE_TEMPLATE_BATCH: 'DUPLICATE_TEMPLATE_BATCH',
});

export const CONTENT_EXIT_CODES = Object.freeze({
  OK: 0,
  VALIDATION_FAILED: 1,
  INPUT_ERROR: 2,
  IO_ERROR: 3,
});

const EXIT_CODE_BY_CODE = Object.freeze({
  INVALID_UTF8: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  PATH_TRAVERSAL: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  MISSING_FRONTMATTER: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  UNCLOSED_FRONTMATTER: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  INVALID_FRONTMATTER_LINE: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  DUPLICATE_FRONTMATTER_KEY: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  MISSING_REQUIRED_FIELD: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  INVALID_ENUM_VALUE: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  INVALID_YEAR: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  INVALID_CANONICAL_SLUG: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  DUPLICATE_CANONICAL_SLUG: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  EMPTY_BODY: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  EMPTY_CORPUS: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  UNREADABLE_FILE: CONTENT_EXIT_CODES.IO_ERROR,
  INVALID_ROOT: CONTENT_EXIT_CODES.INPUT_ERROR,
  MISSING_ARTICLES_DIR: CONTENT_EXIT_CODES.INPUT_ERROR,
  INVALID_INPUT: CONTENT_EXIT_CODES.INPUT_ERROR,
  BROKEN_INTERNAL_LINK: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  INVALID_LINK_TARGET: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  DUPLICATE_TITLE: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  NEAR_DUPLICATE_TITLE: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  DUPLICATE_TEMPLATE_BATCH: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  UNSAFE_RENAME: CONTENT_EXIT_CODES.VALIDATION_FAILED,
});

/** Format a `path:line` location prefix; returns '' when no location is known. */
export function formatLocation(filePath, line = null) {
  if (typeof filePath !== 'string' || filePath === '') return '';
  return line === null || line === undefined ? filePath : `${filePath}:${line}`;
}

/**
 * Base error for all content pipeline failures.
 */
export class ContentError extends Error {
  constructor(message, options = {}) {
    const {
      code = CONTENT_ERROR_CODES.INVALID_INPUT,
      filePath = null,
      line = null,
      field = null,
      cause,
      exitCode,
    } = options;
    const location = formatLocation(filePath, line);
    const formatted = `${location ? `${location}: ` : ''}[${code}] ${message}`;
    super(formatted, cause === undefined ? undefined : { cause });
    this.name = new.target.name;
    this.code = code;
    this.filePath = filePath;
    this.line = line;
    this.field = field;
    this.rawMessage = message;
    this.exitCode = exitCode ?? EXIT_CODE_BY_CODE[code] ?? CONTENT_EXIT_CODES.VALIDATION_FAILED;
  }

  get location() {
    return formatLocation(this.filePath, this.line);
  }

  /** Return the canonical single-line diagnostic including location and code. */
  format() {
    return this.message;
  }

  /** Return a plain object suitable for JSON reports. */
  toJSON() {
    return {
      code: this.code,
      filePath: this.filePath,
      line: this.line,
      field: this.field,
      message: this.rawMessage,
      formatted: this.format(),
      exitCode: this.exitCode,
    };
  }
}

/** Error raised when one article violates the content contract. */
export class ContentValidationError extends ContentError {
  constructor(message, options = {}) {
    super(message, {
      code: CONTENT_ERROR_CODES.INVALID_INPUT,
      ...options,
    });
  }
}

/** Non-fatal audit diagnostic sharing the location/code formatting of errors. */
export class ContentWarning extends ContentError {
  constructor(message, options = {}) {
    super(message, {
      code: CONTENT_WARNING_CODES.NEAR_DUPLICATE_TITLE,
      ...options,
    });
    this.name = 'ContentWarning';
    this.severity = 'warning';
  }
}

/** Aggregate of multiple content errors, preserving per-file diagnostics. */
export class ContentErrorList extends Error {
  constructor(errors = []) {
    const list = errors.map((error) => (
      error instanceof ContentError ? error : toContentError(error)
    ));
    const summary = `Content validation failed with ${list.length} error(s)`;
    super(list.length === 0 ? summary : `${summary}:\n${list.map((e) => e.format()).join('\n')}`);
    this.name = 'ContentErrorList';
    this.errors = list;
    this.exitCode = list.length === 0
      ? CONTENT_EXIT_CODES.OK
      : Math.max(...list.map((e) => e.exitCode));
  }

  format() {
    return this.message;
  }

  toJSON() {
    return this.errors.map((error) => error.toJSON());
  }
}

/** Determine the process exit code for any thrown error. */
export function exitCodeForError(error) {
  if (error instanceof ContentError || error instanceof ContentErrorList) return error.exitCode;
  return CONTENT_EXIT_CODES.INPUT_ERROR;
}

/** Convert an arbitrary error (e.g. from fs) into a classified ContentError. */
export function toContentError(error, context = {}) {
  if (error instanceof ContentError || error instanceof ContentErrorList) return error;
  const code = typeof error?.code === 'string'
    && ['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'ENOTDIR', 'ELOOP'].includes(error.code)
    ? CONTENT_ERROR_CODES.UNREADABLE_FILE
    : CONTENT_ERROR_CODES.INVALID_INPUT;
  return new ContentError(error instanceof Error ? error.message : String(error), {
    code,
    filePath: context.filePath ?? error?.filePath ?? null,
    line: context.line ?? error?.line ?? null,
    field: context.field ?? null,
    cause: error,
  });
}
