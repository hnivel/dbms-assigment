import { Router } from 'express';
import { loginSchema, registerSchema, updateProfileSchema } from '@bk-mart/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './auth.controller.js';

export const authRouter = Router();

authRouter.post('/register', validate('body', registerSchema), controller.register);
authRouter.post('/login', validate('body', loginSchema), controller.login);
authRouter.post('/logout', requireAuth, controller.logout);
authRouter.get('/me', requireAuth, controller.me);
authRouter.patch('/me', requireAuth, validate('body', updateProfileSchema), controller.updateMe);
