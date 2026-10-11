import 'express-session';
import type { UserRole } from '@bk-mart/shared';

declare module 'express-session' {
  interface SessionData {
    user?: { id: number; role: UserRole };
  }
}
