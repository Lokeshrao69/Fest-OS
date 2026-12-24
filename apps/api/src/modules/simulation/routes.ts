import { Router } from 'express';
import { simulationSchema } from '@festos/shared';
import { h, idParam, me, parse } from '../../middleware/http.ts';
import * as e from './engine.ts';

export const simulationRoutes = Router();
simulationRoutes.get('/', h((req) => e.status(me(req))));
simulationRoutes.post('/start', h((req) => e.start(me(req), parse(simulationSchema, req.body)), 201));
simulationRoutes.get('/:id/status', h((req) => e.status(me(req), idParam(req))));
simulationRoutes.post('/:id/pause', h(async (req) => { await owned(req); return e.pause(idParam(req)); }));
simulationRoutes.post('/:id/resume', h(async (req) => { await owned(req); return e.resume(idParam(req)); }));
simulationRoutes.post('/:id/stop', h(async (req) => { await owned(req); return e.stop(idParam(req)); }));
simulationRoutes.post('/:id/reset', h((req) => e.reset(me(req), idParam(req))));
import type { Request } from 'express';
import { notFound } from '../../utilities/errors.ts';
async function owned(req: Request) { if (!(await e.status(me(req), idParam(req)))) throw notFound('Simulation'); }
