export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const noDriver = () => new ApiError(409, 'NO_DRIVER', 'no available driver within range');
export const notFound = (msg) => new ApiError(404, 'NOT_FOUND', msg);
