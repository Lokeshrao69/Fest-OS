import pino from 'pino';
import { env } from '../config/env.ts';
export const log = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: { paths: ['*.password', '*.token', '*.credential', 'req.headers.cookie', '*.csrfToken'], censor: '[redacted]' },
});
