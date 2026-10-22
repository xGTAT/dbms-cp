export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const conflict = (msg) => new ApiError(409, 'CONFLICT', msg);
export const notFound = (msg) => new ApiError(404, 'NOT_FOUND', msg);
export const declinedErr = (code) => new ApiError(402, code, `payment not approved: ${code}`);
