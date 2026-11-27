import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  createAuthMiddleware,
  requireRole,
  signAuthToken,
  verifyPassword,
  type AuthenticatedRequest,
} from '../auth.ts';
import { seedDatabase } from '../seed.ts';
import {
  adjustStock,
  createPurchaseReceipt,
  listMaterials,
  reconcileStock,
  writeAuditLog,
} from '../services/inventoryService.ts';
import {
  createProductionRun,
  listProductBoms,
  listProductionRuns,
} from '../services/productionService.ts';
import {
  approveOrder,
  cancelInvoiceWithCreditNote,
  createSalesOrder,
  dispatchInvoice,
  generateGstInvoice,
  listInvoices,
  listSalesOrders,
  recordPayment,
  rejectOrder,
} from '../services/salesService.ts';
import { getAuditorReports, getDashboardData } from '../services/reportService.ts';
import { evaluateBenchmarkChecks, runFullBenchmarkScenario } from '../services/benchmarkService.ts';
import { fromMilliQty, toMilliQty, toMillipaise, toPaise } from '../../src/shared/decimal.ts';

export function createApiRouter(db: DatabaseSync) {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(db);

  // Healthcheck
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'nexora-erp' });
  });

  // Authentication
  const loginSchema = z.object({
    usernameOrEmail: z.string().min(1),
    password: z.string().min(1),
  });

  router.post('/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Username/email and password are required.' });
      return;
    }
    const { usernameOrEmail, password } = parsed.data;
    const row = db
      .prepare(
        `SELECT id, username, email, full_name, password_hash, role, is_active
         FROM users
         WHERE lower(username) = lower(?) OR lower(email) = lower(?)`
      )
      .get(usernameOrEmail.trim(), usernameOrEmail.trim()) as
      | {
          id: number;
          username: string;
          email: string;
          full_name: string;
          password_hash: string;
          role: 'SALESMAN' | 'ADMIN' | 'PRODUCTION' | 'ACCOUNTANT' | 'OWNER';
          is_active: number;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid credentials. Please verify your username and password.' });
      return;
    }

    if (row.is_active !== 1) {
      res.status(403).json({ error: 'This user account is deactivated.' });
      return;
    }

    const user = {
      id: row.id,
      username: row.username,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
      isActive: true,
    };
    const token = signAuthToken(user);
    writeAuditLog(db, user, 'LOGIN', 'USER', user.id, null, { username: user.username, role: user.role });

    res.json({ token, user });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Master Data: Products, Materials, Customers, Suppliers, BOMs, Settings
  router.get('/master/overview', requireAuth, (_req, res) => {
    const settingsRows = db.prepare('SELECT key, value FROM system_settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const settings = Object.fromEntries(settingsRows.map((s) => [s.key, s.value]));

    const products = db
      .prepare(
        `SELECT p.*, COALESCE(sb.qty_milli, 0) AS stock_milli
         FROM products p
         LEFT JOIN stock_balances sb ON sb.item_type = 'PRODUCT' AND sb.item_id = p.id
         ORDER BY p.id`
      )
      .all() as Array<Record<string, unknown>>;

    const customers = db
      .prepare('SELECT * FROM customers ORDER BY id')
      .all() as Array<Record<string, unknown>>;

    const suppliers = db
      .prepare('SELECT * FROM suppliers ORDER BY id')
      .all() as Array<Record<string, unknown>>;

    const materials = listMaterials(db);
    const boms = listProductBoms(db);

    res.json({
      settings,
      products: products.map((p) => ({
        id: Number(p.id),
        sku: String(p.sku),
        name: String(p.name),
        category: String(p.category),
        packSizeGrams: Number(p.pack_size_grams),
        unit: String(p.unit),
        packetsPerCarton: Number(p.packets_per_carton),
        sellingPricePaise: Number(p.selling_price_paise),
        gstRateBps: Number(p.gst_rate_bps),
        hsnCode: String(p.hsn_code),
        isActive: Number(p.is_active) === 1,
        currentQtyPackets: Math.floor(fromMilliQty(Number(p.stock_milli))),
      })),
      customers: customers.map((c) => ({
        id: Number(c.id),
        code: String(c.code),
        name: String(c.name),
        customerType: String(c.customer_type),
        gstin: String(c.gstin),
        state: String(c.state),
        billingAddress: String(c.billing_address),
        shippingAddress: String(c.shipping_address),
        phone: String(c.phone),
        creditLimitPaise: Number(c.credit_limit_paise),
        paymentTerms: String(c.payment_terms),
        assignedSalesmanId: c.assigned_salesman_id ? Number(c.assigned_salesman_id) : null,
      })),
      suppliers: suppliers.map((s) => ({
        id: Number(s.id),
        code: String(s.code),
        name: String(s.name),
        gstin: String(s.gstin),
        state: String(s.state),
        address: String(s.address),
        phone: String(s.phone),
      })),
      materials,
      boms,
    });
  });

  // Create Product (Admin/Owner)
  router.post(
    '/products',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          sku: z.string().min(2),
          name: z.string().min(2),
          category: z.string().min(2),
          packSizeGrams: z.number().int().positive(),
          packetsPerCarton: z.number().int().positive(),
          sellingPriceRupees: z.number().positive(),
          gstRatePct: z.number().min(0).max(28),
          hsnCode: z.string().min(4),
        });
        const data = schema.parse(req.body);
        const result = db
          .prepare(
            `INSERT INTO products (sku, name, category, pack_size_grams, unit, packets_per_carton, selling_price_paise, gst_rate_bps, hsn_code)
             VALUES (?, ?, ?, ?, 'packet', ?, ?, ?, ?)`
          )
          .run(
            data.sku.trim().toUpperCase(),
            data.name.trim(),
            data.category.trim(),
            data.packSizeGrams,
            data.packetsPerCarton,
            toPaise(data.sellingPriceRupees),
            Math.round(data.gstRatePct * 100),
            data.hsnCode.trim()
          );
        const prodId = Number(result.lastInsertRowid);
        db.prepare(
          `INSERT INTO stock_balances (item_type, item_id, qty_milli, unit) VALUES ('PRODUCT', ?, 0, 'packet')`
        ).run(prodId);
        writeAuditLog(db, req.user!, 'CREATE_PRODUCT', 'PRODUCT', prodId, null, data);
        res.status(201).json({ id: prodId });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create product' });
      }
    }
  );

  // Create Customer (Admin/Owner)
  router.post(
    '/customers',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          code: z.string().min(2),
          name: z.string().min(2),
          customerType: z.enum(['RETAILER', 'DISTRIBUTOR']),
          gstin: z.string().default(''),
          state: z.string().min(2),
          billingAddress: z.string().min(4),
          phone: z.string().min(6),
          creditLimitRupees: z.number().min(0).default(50000),
          paymentTerms: z.string().default('Net 15'),
        });
        const data = schema.parse(req.body);
        const resInsert = db
          .prepare(
            `INSERT INTO customers (code, name, customer_type, gstin, state, billing_address, shipping_address, phone, credit_limit_paise, payment_terms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            data.code.trim().toUpperCase(),
            data.name.trim(),
            data.customerType,
            data.gstin.trim().toUpperCase(),
            data.state.trim(),
            data.billingAddress.trim(),
            data.billingAddress.trim(),
            data.phone.trim(),
            toPaise(data.creditLimitRupees),
            data.paymentTerms
          );
        const customerId = Number(resInsert.lastInsertRowid);
        writeAuditLog(db, req.user!, 'CREATE_CUSTOMER', 'CUSTOMER', customerId, null, data);
        res.status(201).json({ id: customerId });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create customer' });
      }
    }
  );

  // Create Material (Admin/Production/Owner)
  router.post(
    '/materials',
    requireAuth,
    requireRole('ADMIN', 'PRODUCTION', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          code: z.string().min(2),
          name: z.string().min(2),
          category: z.enum(['RAW_MATERIAL', 'PACKAGING']),
          unit: z.enum(['kg', 'g', 'litre', 'ml', 'piece']),
          standardRateRupees: z.number().positive(),
          reorderLevel: z.number().min(0),
        });
        const data = schema.parse(req.body);
        const resInsert = db
          .prepare(
            `INSERT INTO materials (code, name, category, unit, standard_rate_paise, weighted_avg_rate_millipaise, reorder_level_milli)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            data.code.trim().toUpperCase(),
            data.name.trim(),
            data.category,
            data.unit,
            toPaise(data.standardRateRupees),
            toMillipaise(data.standardRateRupees),
            toMilliQty(data.reorderLevel)
          );
        const matId = Number(resInsert.lastInsertRowid);
        db.prepare(
          `INSERT INTO stock_balances (item_type, item_id, qty_milli, unit) VALUES ('MATERIAL', ?, 0, ?)`
        ).run(matId, data.unit);
        writeAuditLog(db, req.user!, 'CREATE_MATERIAL', 'MATERIAL', matId, null, data);
        res.status(201).json({ id: matId });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create material' });
      }
    }
  );

  // Purchases
  router.get('/purchases', requireAuth, (_req, res) => {
    const purchases = db
      .prepare(
        `SELECT p.*, s.name AS supplier_name, u.full_name AS created_by_name
         FROM purchases p
         JOIN suppliers s ON s.id = p.supplier_id
         JOIN users u ON u.id = p.created_by
         ORDER BY p.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const getItems = db.prepare(
      `SELECT pi.*, m.name AS material_name, m.code AS material_code
       FROM purchase_items pi
       JOIN materials m ON m.id = pi.material_id
       WHERE pi.purchase_id = ?`
    );

    res.json(
      purchases.map((p) => ({
        id: Number(p.id),
        grnNumber: String(p.grn_number),
        supplierId: Number(p.supplier_id),
        supplierName: String(p.supplier_name),
        supplierInvoiceNo: String(p.supplier_invoice_no),
        purchaseDate: String(p.purchase_date),
        totalAmountPaise: Number(p.total_amount_paise),
        notes: p.notes ? String(p.notes) : null,
        createdByName: String(p.created_by_name),
        items: getItems.all(Number(p.id)),
      }))
    );
  });

  router.post(
    '/purchases',
    requireAuth,
    requireRole('PRODUCTION', 'ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          supplierId: z.number().int().positive(),
          supplierInvoiceNo: z.string().min(1),
          purchaseDate: z.string().min(8),
          notes: z.string().optional(),
          items: z.array(
            z.object({
              materialId: z.number().int().positive(),
              qty: z.number().positive(),
              rateRupees: z.number().positive(),
              batchNo: z.string().optional(),
              expiryDate: z.string().optional(),
            })
          ),
        });
        const data = schema.parse(req.body);
        const result = createPurchaseReceipt(db, data, req.user!);
        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to record purchase' });
      }
    }
  );

  // BOMs & Production Runs
  router.get('/boms', requireAuth, (_req, res) => {
    res.json(listProductBoms(db));
  });

  router.get('/production', requireAuth, (_req, res) => {
    res.json(listProductionRuns(db));
  });

  router.post(
    '/production',
    requireAuth,
    requireRole('PRODUCTION', 'ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          productId: z.number().int().positive(),
          batchSize: z.number().positive(),
          actualIngredients: z.array(
            z.object({
              materialId: z.number().int().positive(),
              actualQty: z.number().min(0),
            })
          ),
          actualGoodPackets: z.number().int().positive(),
          damagedPouches: z.number().int().min(0),
          cartonsUsed: z.number().int().min(0),
          scrapKg: z.number().min(0).optional(),
          labourCostRupees: z.number().min(0),
          overheadCostRupees: z.number().min(0),
          runDate: z.string().min(8),
          notes: z.string().optional(),
          idempotencyKey: z.string().optional(),
        });
        const data = schema.parse(req.body);
        const run = createProductionRun(db, data, req.user!);
        res.status(201).json(run);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Production run failed' });
      }
    }
  );

  // Inventory & Immutable Stock Ledger
  router.get('/inventory/reconcile', requireAuth, (_req, res) => {
    res.json(reconcileStock(db));
  });

  router.get('/stock-ledger', requireAuth, (req, res) => {
    const itemType = req.query.itemType as string | undefined;
    const itemId = req.query.itemId ? Number(req.query.itemId) : undefined;
    let query = `
      SELECT sl.*,
             CASE
               WHEN sl.item_type = 'MATERIAL' THEN (SELECT name FROM materials WHERE id = sl.item_id)
               ELSE (SELECT name FROM products WHERE id = sl.item_id)
             END AS item_name,
             u.full_name AS user_name
      FROM stock_ledger sl
      JOIN users u ON u.id = sl.user_id
    `;
    const conditions: string[] = [];
    const params: Array<string | number> = [];
    if (itemType === 'MATERIAL' || itemType === 'PRODUCT') {
      conditions.push('sl.item_type = ?');
      params.push(itemType);
    }
    if (itemId && !Number.isNaN(itemId)) {
      conditions.push('sl.item_id = ?');
      params.push(itemId);
    }
    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    query += ' ORDER BY sl.id DESC LIMIT 300';
    const rows = db.prepare(query).all(...params);
    res.json(rows);
  });

  router.post(
    '/inventory/adjust',
    requireAuth,
    requireRole('ADMIN', 'PRODUCTION', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          itemType: z.enum(['MATERIAL', 'PRODUCT']),
          itemId: z.number().int().positive(),
          movementType: z.enum(['STOCK_ADJUSTMENT', 'DAMAGE', 'SCRAP']),
          qtyDelta: z.number(),
          reason: z.string().min(3),
        });
        const data = schema.parse(req.body);
        const result = adjustStock(db, data, req.user!);
        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Stock adjustment failed' });
      }
    }
  );

  // Sales Orders
  router.get('/orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const salesmanFilter = user.role === 'SALESMAN' ? user.id : undefined;
    res.json(listSalesOrders(db, salesmanFilter));
  });

  router.post(
    '/orders',
    requireAuth,
    requireRole('SALESMAN', 'ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          customerId: z.number().int().positive(),
          orderDate: z.string().min(8),
          notes: z.string().optional(),
          clientOfflineId: z.string().optional(),
          items: z.array(
            z.object({
              productId: z.number().int().positive(),
              qtyPackets: z.number().int().positive(),
            })
          ),
        });
        const data = schema.parse(req.body);
        const order = createSalesOrder(db, data, req.user!);
        res.status(201).json(order);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Order creation failed' });
      }
    }
  );

  router.post(
    '/orders/:id/approve',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const orderId = Number(req.params.id);
        const body = req.body as {
          items?: Array<{ productId: number; qtyPackets: number; unitPricePaise?: number }>;
        };
        const updated = approveOrder(db, orderId, body ?? null, req.user!);
        res.json(updated);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Approval failed';
        const status = msg.toLowerCase().includes('insufficient') ? 409 : 400;
        res.status(status).json({ error: msg });
      }
    }
  );

  router.post(
    '/orders/:id/reject',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const orderId = Number(req.params.id);
        const schema = z.object({ reason: z.string().min(3) });
        const { reason } = schema.parse(req.body);
        const updated = rejectOrder(db, orderId, reason, req.user!);
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Rejection failed' });
      }
    }
  );

  router.post(
    '/orders/:id/invoice',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const orderId = Number(req.params.id);
        const invoiceDate = (req.body?.invoiceDate as string) || new Date().toISOString().slice(0, 10);
        const invoice = generateGstInvoice(db, orderId, invoiceDate, req.user!);
        res.status(201).json(invoice);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invoice generation failed';
        const status = msg.toLowerCase().includes('insufficient') ? 409 : 400;
        res.status(status).json({ error: msg });
      }
    }
  );

  // Invoices, Dispatches, Credit Notes, Payments
  router.get('/invoices', requireAuth, (_req, res) => {
    res.json(listInvoices(db));
  });

  router.post(
    '/invoices/:id/dispatch',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const invoiceId = Number(req.params.id);
        const schema = z.object({
          dispatchDate: z.string().min(8),
          vehicleNo: z.string().optional(),
          notes: z.string().optional(),
          items: z
            .array(
              z.object({
                productId: z.number().int().positive(),
                qtyPackets: z.number().int().min(0),
              })
            )
            .optional(),
        });
        const data = schema.parse(req.body);
        const result = dispatchInvoice(db, invoiceId, data, req.user!);
        res.status(201).json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Dispatch failed';
        const status = msg.toLowerCase().includes('insufficient') ? 409 : 400;
        res.status(status).json({ error: msg });
      }
    }
  );

  router.post(
    '/invoices/:id/cancel',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const invoiceId = Number(req.params.id);
        const schema = z.object({ reason: z.string().min(3) });
        const { reason } = schema.parse(req.body);
        const result = cancelInvoiceWithCreditNote(db, invoiceId, reason, req.user!);
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Cancellation failed' });
      }
    }
  );

  router.get('/payments', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, c.name AS customer_name, inv.invoice_number, u.full_name AS recorded_by_name
         FROM payments p
         JOIN customers c ON c.id = p.customer_id
         JOIN invoices inv ON inv.id = p.invoice_id
         JOIN users u ON u.id = p.recorded_by
         ORDER BY p.id DESC`
      )
      .all();
    res.json(rows);
  });

  router.post(
    '/payments',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({
          invoiceId: z.number().int().positive(),
          paymentDate: z.string().min(8),
          amountRupees: z.number().positive(),
          paymentMode: z.enum(['UPI', 'NEFT', 'RTGS', 'CHEQUE', 'CASH']),
          referenceNo: z.string().min(2),
          notes: z.string().optional(),
        });
        const data = schema.parse(req.body);
        const result = recordPayment(db, data, req.user!);
        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Payment recording failed' });
      }
    }
  );

  // Dashboard & Auditor Reports (All roles can view relevant dashboard/reports, Accountant is strictly read-only)
  router.get('/dashboard', requireAuth, (_req, res) => {
    res.json(getDashboardData(db));
  });

  router.get('/reports', requireAuth, (req, res) => {
    const fromDate = req.query.fromDate as string | undefined;
    const toDate = req.query.toDate as string | undefined;
    res.json(getAuditorReports(db, { fromDate, toDate }));
  });

  // Benchmark Scenario Controls (Admin & Owner)
  router.get('/benchmark/verify', requireAuth, (_req, res) => {
    res.json(evaluateBenchmarkChecks(db));
  });

  router.post(
    '/benchmark/run',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (_req, res) => {
      try {
        const result = runFullBenchmarkScenario(db);
        res.json(result);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Benchmark run failed' });
      }
    }
  );

  router.post(
    '/benchmark/reset',
    requireAuth,
    requireRole('ADMIN', 'OWNER'),
    (_req, res) => {
      try {
        seedDatabase(db, { reset: true });
        res.json({ status: 'reset', checks: evaluateBenchmarkChecks(db) });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Benchmark reset failed' });
      }
    }
  );

  return router;
}
