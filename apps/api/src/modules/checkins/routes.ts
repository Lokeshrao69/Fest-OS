import { Router } from 'express';
import { scanSchema } from '@festos/shared';
import { allow, h, me, parse } from '../../middleware/http.ts';
import { checkpoints, recentScans, scan } from './service.ts';

export const checkinRoutes = Router();
checkinRoutes.use(['/check-ins', '/check-outs', '/checkpoints', '/scans'], allow('security', 'admin'));
checkinRoutes.post('/check-ins', h((req) => scan(me(req), parse(scanSchema, req.body), 'in')));
checkinRoutes.post('/check-outs', h((req) => scan(me(req), parse(scanSchema, req.body), 'out')));
checkinRoutes.get('/checkpoints', h((req) => checkpoints(me(req))));
checkinRoutes.get('/scans', h((req) => recentScans(me(req))));
