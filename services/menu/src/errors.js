export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const outOfStock = (detail) => new ApiError(409, 'OUT_OF_STOCK', detail || 'insufficient stock');
export const badRequest = (msg) => new ApiError(400, 'BAD_REQUEST', msg);
export const notFound = (msg) => new ApiError(404, 'NOT_FOUND', msg);
