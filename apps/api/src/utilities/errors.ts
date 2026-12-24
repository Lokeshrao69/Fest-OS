export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const badRequest = (m: string, d?: unknown) => new AppError(400, 'BAD_REQUEST', m, d);
export const forbidden = (m = 'You do not have access to this') => new AppError(403, 'FORBIDDEN', m);
export const notFound = (what = 'Record') => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, m: string, d?: unknown) => new AppError(409, code, m, d);
export interface PgError { code?: string; constraint?: string; message: string }
export const isPg = (e: unknown, code: string, constraint?: string): e is PgError =>
  typeof e === 'object' && e !== null && (e as PgError).code === code && (!constraint || (e as PgError).constraint === constraint);
