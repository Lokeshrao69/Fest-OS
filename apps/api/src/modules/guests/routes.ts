import { Router } from 'express';
import { z } from 'zod';
import { accessSchema, guestSchema, PASS_TYPES, ZONES } from '@festos/shared';
import { allow, h, idParam, inviteLimiter, me, pageOf, parse } from '../../middleware/http.ts';
import * as g from './service.ts';
import { listPasses, myPass, passScans, readmit, setAccess, setPass, tracker } from '../passes/service.ts';

const note = z.object({ note: z.string().trim().max(500).default('') });
const answer = z.enum(['accept', 'decline']);
export const guestRoutes = Router();
guestRoutes.get('/me', allow('guest'), h((req) => g.myGuest(me(req))));
guestRoutes.post('/me/:answer', allow('guest'), h((req) => g.respondAsUser(me(req), parse(answer, req.params.answer) === 'accept', parse(note, req.body ?? {}).note)));
guestRoutes.use(allow('club', 'programme'));
guestRoutes.get('/', h((req) => g.listGuests(me(req), pageOf(req))));
guestRoutes.post('/', h((req) => g.createGuest(me(req), parse(guestSchema, req.body)), 201));
guestRoutes.put('/:id', h((req) => g.updateGuest(me(req), idParam(req), parse(guestSchema, req.body))));
guestRoutes.post('/:id/invitations', h((req) => g.invite(me(req), idParam(req))));
guestRoutes.post('/:id/cancel', h((req) => g.cancelInvite(me(req), idParam(req))));

/** No session: the 256-bit link itself is the credential. */
export const invitationRoutes = Router();
const token = z.string().regex(/^[\w-]{43}$/, 'Invalid invitation link');
invitationRoutes.use(inviteLimiter);
invitationRoutes.get('/:token', h((req) => g.viewByToken(parse(token, req.params.token))));
invitationRoutes.post('/:token/:answer', h((req) => g.respondByToken(parse(token, req.params.token), parse(answer, req.params.answer) === 'accept', parse(note, req.body ?? {}).note)));

export const passRoutes = Router();
passRoutes.get('/me', h((req) => myPass(me(req))));
passRoutes.get('/', allow('fest'), h((req) => listPasses(me(req), { search: parse(z.string().max(80).optional(), req.query.search), type: parse(z.enum(PASS_TYPES).optional(), req.query.type || undefined), where: parse(z.enum(['inside', 'left', 'never', ...ZONES]).optional(), req.query.where || undefined), ...pageOf(req) })));
passRoutes.get('/tracker', allow('fest'), h((req) => tracker(me(req))));
passRoutes.get('/:id/scans', allow('fest'), h((req) => passScans(me(req), idParam(req))));
passRoutes.put('/:id/access', allow('fest'), h((req) => setAccess(me(req), idParam(req), parse(accessSchema, req.body).zones)));
passRoutes.post('/:id/revoke', allow('fest'), h((req) => setPass(me(req), idParam(req), 'revoke')));
passRoutes.post('/:id/restore', allow('fest'), h((req) => setPass(me(req), idParam(req), 'restore')));
passRoutes.post('/:id/readmit', allow('fest'), h((req) => readmit(me(req), idParam(req), parse(z.object({ zone: z.enum(ZONES) }), req.body).zone)));
passRoutes.post('/:id/regenerate', allow('fest'), h((req) => setPass(me(req), idParam(req), 'regenerate')));
