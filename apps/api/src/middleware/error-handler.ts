import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ApiErrorBody } from '@bk-mart/shared';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

const PG_UNIQUE_VIOLATION = '23505';
const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_RESTRICT_VIOLATION = '23001';
const PG_CHECK_VIOLATION = '23514';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const appError = toAppError(error);
  if (appError.status >= 500) logger.error({ err: error }, 'unhandled error');

  const body: ApiErrorBody = {
    error: { code: appError.code, message: appError.message, details: appError.details },
  };
  res.status(appError.status).json(body);
};

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const pgCode = (error as { code?: string }).code;
  if (pgCode === PG_UNIQUE_VIOLATION)
    return new AppError(409, 'CONFLICT', 'Resource already exists');
  if (pgCode === PG_FOREIGN_KEY_VIOLATION || pgCode === PG_RESTRICT_VIOLATION)
    return new AppError(409, 'CONFLICT', 'Resource is referenced by other data');
  if (pgCode === PG_CHECK_VIOLATION) return new AppError(400, 'BAD_REQUEST', 'Constraint violated');

  // body-parser marks malformed JSON (400) and oversized bodies (413) with a client status.
  const { status, expose } = error as { status?: number; expose?: boolean };
  if (expose && status !== undefined && status >= 400 && status < 500) {
    return new AppError(
      status,
      status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST',
      'Invalid request body',
    );
  }

  return new AppError(500, 'INTERNAL', 'Internal server error');
}
