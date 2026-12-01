/** Fehler mit maschinenlesbarem Code (z. B. "cooldown", "same_bath", "too_far"). */
export class ApiError extends Error {
  constructor(code, message, extra = {}) {
    super(message || code);
    this.code = code;
    Object.assign(this, extra);
  }
}
