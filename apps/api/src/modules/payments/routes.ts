import { Router } from 'express';
import { z } from 'zod';
import { orderSchema, payStallSchema, redeemSchema, refundSchema, topupSchema } from '@festos/shared';
import { allow, h, idempotencyKey, idParam, me, pageOf, parse } from '../../middleware/http.ts';
import * as p from './service.ts';
import * as w from '../wallet/service.ts';

export const walletRoutes = Router();
walletRoutes.use(allow('attendee'));
walletRoutes.get('/', h((req) => w.getWallet(me(req))));
walletRoutes.get('/transactions', h((req) => w.walletHistory(me(req), pageOf(req))));
walletRoutes.post('/topups', h((req) => w.startTopup(me(req), parse(topupSchema, req.body).amountPaise, idempotencyKey(req)), 201));
walletRoutes.post('/topups/:id/confirm', h((req) => w.settleTopup(me(req), idParam(req), parse(z.object({ outcome: z.enum(['success', 'failure', 'cancel']) }), req.body).outcome)));

export const paymentRequestRoutes = Router();
paymentRequestRoutes.use(allow('attendee'));
paymentRequestRoutes.get('/:code', h((req) => p.reviewRequest(me(req), parse(z.string().regex(/^[A-Za-z0-9]{7}$/, 'Order codes have 7 characters'), req.params.code))));
paymentRequestRoutes.post('/:id/authorise', h((req) => p.authorise(me(req), idParam(req))));
paymentRequestRoutes.post('/:id/pay', h((req) => p.payRequest(me(req), idParam(req), idempotencyKey(req))));
paymentRequestRoutes.post('/:id/withdraw', h((req) => p.withdraw(me(req), idParam(req))));

export const paymentRoutes = Router();
paymentRoutes.post('/redeem', allow('vendor'), h((req) => p.redeem(me(req), parse(redeemSchema, req.body), idempotencyKey(req))));
paymentRoutes.post('/stall', allow('attendee'), h((req) => p.payStall(me(req), parse(payStallSchema, req.body), idempotencyKey(req)), 201));
paymentRoutes.get('/:id', h((req) => p.receipt(me(req), idParam(req))));

export const refundRoutes = Router();
refundRoutes.get('/', allow('vendor', 'money'), h((req) => p.listRefunds(me(req))));
refundRoutes.post('/', allow('vendor'), h((req) => p.requestRefund(me(req), parse(refundSchema, req.body)), 201));
refundRoutes.post('/:id/approve', allow('money'), h((req) => p.decideRefund(me(req), idParam(req), true)));
refundRoutes.post('/:id/reject', allow('money'), h((req) => p.decideRefund(me(req), idParam(req), false)));

export const orderRoutes = Router();
orderRoutes.post('/', allow('vendor'), h((req) => p.createOrder(me(req), parse(orderSchema, req.body).items, idempotencyKey(req)), 201));
orderRoutes.get('/waiting', allow('vendor'), h((req) => p.waitingOrders(me(req))));
orderRoutes.post('/:id/hand-over', allow('vendor'), h((req) => p.handOver(me(req), idParam(req))));
orderRoutes.get('/:id', allow('vendor', 'money'), h((req) => p.orderStatus(me(req), idParam(req))));
orderRoutes.post('/:id/cancel', allow('vendor'), h((req) => p.cancelOrder(me(req), idParam(req))));
