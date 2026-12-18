export class IngestionError extends Error {
  constructor(message, status = 422, code = 'VALIDATION_ERROR') { super(message); this.status = status; this.code = code; }
}
export function requireValue(condition, message) { if (!condition) throw new IngestionError(message); }
