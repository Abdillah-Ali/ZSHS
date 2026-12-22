export class AppError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code }
}
export const badRequest = (m='Invalid request') => new AppError(400,'BAD_REQUEST',m)
export const unauthorized = () => new AppError(401,'UNAUTHENTICATED','Sign in is required')
export const forbidden = () => new AppError(403,'FORBIDDEN','You do not have permission to perform this action')
export const notFound = () => new AppError(404,'NOT_FOUND','The requested item was not found')
export const conflict = (m='This operation conflicts with the current record state') => new AppError(409,'CONFLICT',m)
