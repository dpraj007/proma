// Error type shared by the whole CLI library.
//
// Parsers never throw on bad project content (they report `errors` arrays).
// PromaError is thrown only for programmer or environment faults: an unknown
// record id passed to an edit helper, an unsafe path, a failed write.

export class PromaError extends Error {
  /**
   * @param {string} code  stable machine code, e.g. 'E_NO_RECORD'
   * @param {string} message
   * @param {object} [details]  extra data, copied onto `error.details`
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PromaError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}
