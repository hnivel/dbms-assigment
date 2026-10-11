import type { RequestHandler } from 'express';
import { z, type ZodType } from 'zod';
import { badRequest } from '../lib/errors.js';

type Source = 'body' | 'query' | 'params';

/**
 * Validates one part of the request with a zod schema and stores the parsed value in
 * `res.locals[source]`, so handlers read typed, coerced data instead of the raw request.
 */
export function validate(source: Source, schema: ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return next(badRequest('Invalid request', z.flattenError(result.error)));
    }
    res.locals[source] = result.data;
    next();
  };
}
