import { Router } from 'express';
import { z } from 'zod';
import { bookingSchema, BOOKING_STATUSES, recommendSchema, rejectSchema } from '@festos/shared';
import { allow, h, idParam, me, pageOf, parse } from '../../middleware/http.ts';
import { db } from '../../database/pool.ts';
import * as s from './service.ts';

export const bookingRoutes = Router();
bookingRoutes.use(allow('club', 'bookings'));
bookingRoutes.get('/', h((req) => s.listBookings(me(req), { status: parse(z.enum(BOOKING_STATUSES).optional(), req.query.status || undefined), ...pageOf(req) })));
bookingRoutes.post('/recommendations', h((req) => s.recommend(db, me(req).festivalId, parse(recommendSchema, req.body))));
bookingRoutes.post('/', allow('club'), h((req) => s.createBooking(me(req), parse(bookingSchema, req.body)), 201));
bookingRoutes.get('/:id', h((req) => s.getBooking(me(req), idParam(req))));
bookingRoutes.put('/:id', allow('club'), h((req) => s.updateBooking(me(req), idParam(req), parse(bookingSchema, req.body))));
bookingRoutes.post('/:id/approve', allow('bookings'), h((req) => s.approveBooking(me(req), idParam(req))));
bookingRoutes.post('/:id/reject', allow('bookings'), h((req) => s.rejectBooking(me(req), idParam(req), parse(rejectSchema, req.body))));
bookingRoutes.post('/:id/cancel', h((req) => s.cancelBooking(me(req), idParam(req))));
bookingRoutes.post('/:id/apply-alternative', allow('club'), h((req) => s.applyAlternative(me(req), idParam(req), parse(z.object({ venueId: z.uuid(), startTime: z.iso.datetime({ offset: true }), endTime: z.iso.datetime({ offset: true }) }).refine((v) => Date.parse(v.endTime) > Date.parse(v.startTime), 'End must be after start'), req.body))));
