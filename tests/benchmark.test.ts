import { describe, expect, it } from 'vitest';
import { createDatabase } from '../server/db.ts';
import { seedDatabase } from '../server/seed.ts';
import { hashPassword, verifyPassword, signAuthToken, verifyAuthToken } from '../server/auth.ts';
import {
  calculateGstBreakdown,
  calcVarianceBps,
  classifyVariance,
  convertQuantity,
} from '../src/shared/decimal.ts';
import { runFullBenchmarkScenario } from '../server/services/benchmarkService.ts';
import {
  createPurchaseReceipt,
  reconcileStock,
  adjustStock,
} from '../server/services/inventoryService.ts';
import { createProductionRun } from '../server/services/productionService.ts';
import {
  approveOrder,
  cancelInvoiceWithCreditNote,
  createSalesOrder,
  dispatchInvoice,
  generateGstInvoice,
  recordPayment,
} from '../server/services/salesService.ts';

describe('NEXORA Core Business Logic & Section 5 Benchmark', () => {
  it('verifies password hashing and HMAC session tokens', () => {
    const hash = hashPassword('Demo@1234');
    expect(verifyPassword('Demo@1234', hash)).toBe(true);
    expect(verifyPassword('WrongPass', hash)).toBe(false);

    const token = signAuthToken({
      id: 1,
      username: 'admin',
      email: 'admin@nexora.local',
      fullName: 'Priya Sundaram',
      role: 'ADMIN',
      isActive: true,
    });
    const decoded = verifyAuthToken(token);
    expect(decoded?.username).toBe('admin');
    expect(decoded?.role).toBe('ADMIN');
  });

  it('performs accurate unit conversions without hardcoded carton assumptions', () => {
    expect(convertQuantity(1.2, 'kg', 'g')).toBe(1200);
    expect(convertQuantity(500, 'ml', 'litre')).toBe(0.5);
    expect(convertQuantity(9, 'carton', 'packet', 20)).toBe(180);
    expect(convertQuantity(8, 'carton', 'packet', 10)).toBe(80);
    expect(() => convertQuantity(1, 'carton', 'packet')).toThrow();
  });

  it('computes CGST/SGST for intra-state and IGST for inter-state supplies', () => {
    const intra = calculateGstBreakdown(750000, 500, 'Tamil Nadu', 'Tamil Nadu');
    expect(intra.supplyType).toBe('INTRA_STATE');
    expect(intra.cgstPaise).toBe(18750);
    expect(intra.sgstPaise).toBe(18750);
    expect(intra.igstPaise).toBe(0);
    expect(intra.totalPaise).toBe(787500);

    const inter = calculateGstBreakdown(600000, 500, 'Karnataka', 'Tamil Nadu');
    expect(inter.supplyType).toBe('INTER_STATE');
    expect(inter.cgstPaise).toBe(0);
    expect(inter.sgstPaise).toBe(0);
    expect(inter.igstPaise).toBe(30000);
    expect(inter.totalPaise).toBe(630000);
  });

  it('distinguishes negative yield variance from positive consumption variance', () => {
    const oilVarBps = calcVarianceBps(10500, 10000); // +5%
    expect(oilVarBps).toBe(500);
    expect(classifyVariance(oilVarBps, 300, 'CONSUMPTION')).toBe('WARNING');

    const yieldVarBps = calcVarianceBps(188000, 200000); // -6%
    expect(yieldVarBps).toBe(-600);
    expect(classifyVariance(yieldVarBps, 300, 'YIELD')).toBe('CRITICAL');
  });

  it('executes the full Section 5 Benchmark Scenario and passes all 12 checks + stock reconciliation', () => {
    const db = createDatabase(':memory:');
    const result = runFullBenchmarkScenario(db);

    expect(result.checks.allPassed).toBe(true);
    for (const check of result.checks.checks) {
      expect(check.passed, `Benchmark check failed: ${check.label} (${check.actual})`).toBe(true);
    }

    // Verify exact weighted average flour rate: ₹43.125/kg = 43125 millipaise
    const flourRow = db
      .prepare("SELECT weighted_avg_rate_millipaise FROM materials WHERE code = 'RM-FLOUR'")
      .get() as { weighted_avg_rate_millipaise: number };
    expect(flourRow.weighted_avg_rate_millipaise).toBe(43125);

    // Verify invoice numbering FY 2026-27
    expect(result.invoiceA.invoiceNumber).toBe('NX/2026-27/0001');

    // Verify Distributor B approval fails cleanly with insufficient stock (shortage 32)
    const adminRow = db.prepare("SELECT * FROM users WHERE username = 'admin'").get() as {
      id: number;
      username: string;
      email: string;
      full_name: string;
      role: 'ADMIN';
      is_active: number;
    };
    const adminUser = {
      id: adminRow.id,
      username: adminRow.username,
      email: adminRow.email,
      fullName: adminRow.full_name,
      role: adminRow.role,
      isActive: true,
    };

    expect(() => approveOrder(db, result.orderB.id, null, adminUser)).toThrow(/Insufficient finished-goods stock/);

    // Verify payment over-allocation is blocked
    expect(() =>
      recordPayment(
        db,
        {
          invoiceId: result.invoiceA.id,
          paymentDate: '2026-11-27',
          amountRupees: 4000, // Only 3875 outstanding!
          paymentMode: 'CASH',
          referenceNo: 'OVERPAY-1',
        },
        adminUser
      )
    ).toThrow(/Over-allocation prevented/);

    // Verify stock balances reconcile 100% with immutable stock_ledger
    const recon = reconcileStock(db);
    expect(recon.length).toBeGreaterThan(0);
    expect(recon.every((r) => r.isReconciled)).toBe(true);
  });

  it('supports second pack size (Murukku 500 g) sharing BOM recipe & invoice cancellation via Credit Note', () => {
    const db = createDatabase(':memory:');
    seedDatabase(db, { reset: true });

    const admin = {
      id: 3,
      username: 'admin',
      email: 'admin@nexora.local',
      fullName: 'Admin',
      role: 'ADMIN' as const,
      isActive: true,
    };
    const prodUser = {
      id: 4,
      username: 'production',
      email: 'production@nexora.local',
      fullName: 'Production',
      role: 'PRODUCTION' as const,
      isActive: true,
    };

    const murukku500 = db.prepare("SELECT id FROM products WHERE sku = 'MRK-500G'").get() as { id: number };
    const flour = db.prepare("SELECT id FROM materials WHERE code = 'RM-FLOUR'").get() as { id: number };
    const oil = db.prepare("SELECT id FROM materials WHERE code = 'RM-OIL'").get() as { id: number };
    const spice = db.prepare("SELECT id FROM materials WHERE code = 'RM-SPICE'").get() as { id: number };

    // 1 batch of Murukku 500 g expects 80 packets
    const run = createProductionRun(
      db,
      {
        productId: murukku500.id,
        batchSize: 1,
        actualIngredients: [
          { materialId: flour.id, actualQty: 40 },
          { materialId: oil.id, actualQty: 10 },
          { materialId: spice.id, actualQty: 1.2 },
        ],
        actualGoodPackets: 80,
        damagedPouches: 0,
        cartonsUsed: 8,
        labourCostRupees: 1000,
        overheadCostRupees: 500,
        runDate: '2026-11-27',
      },
      prodUser
    );
    expect(run.expectedOutputPackets).toBe(80);
    expect(run.actualGoodPackets).toBe(80);

    // Order, invoice, dispatch 20 pkts of Murukku 500g, then cancel via Credit Note -> stock returns!
    const retailer = db.prepare("SELECT id FROM customers WHERE code = 'CUST-RET-A'").get() as { id: number };
    const order = createSalesOrder(
      db,
      {
        customerId: retailer.id,
        orderDate: '2026-11-27',
        items: [{ productId: murukku500.id, qtyPackets: 20 }],
      },
      admin
    );
    approveOrder(db, order.id, null, admin);
    const inv = generateGstInvoice(db, order.id, '2026-11-27', admin);
    dispatchInvoice(db, inv.id, { dispatchDate: '2026-11-27' }, admin);

    const beforeCancel = db
      .prepare("SELECT qty_milli FROM stock_balances WHERE item_type = 'PRODUCT' AND item_id = ?")
      .get(murukku500.id) as { qty_milli: number };
    expect(beforeCancel.qty_milli).toBe(70000); // 10 opening + 80 produced - 20 dispatched = 70

    const cn = cancelInvoiceWithCreditNote(db, inv.id, 'Customer returned damaged carton', admin);
    expect(cn.creditNoteNumber).toContain('CN/2026-27/');

    const afterCancel = db
      .prepare("SELECT qty_milli FROM stock_balances WHERE item_type = 'PRODUCT' AND item_id = ?")
      .get(murukku500.id) as { qty_milli: number };
    expect(afterCancel.qty_milli).toBe(90000); // 70 + 20 returned = 90

    // Verify atomic rollback on failed production run (excessive oil > stock)
    expect(() =>
      createProductionRun(
        db,
        {
          productId: murukku500.id,
          batchSize: 1,
          actualIngredients: [
            { materialId: flour.id, actualQty: 40 },
            { materialId: oil.id, actualQty: 999 }, // Exceeds available 20L
            { materialId: spice.id, actualQty: 1.2 },
          ],
          actualGoodPackets: 80,
          damagedPouches: 0,
          cartonsUsed: 8,
          labourCostRupees: 1000,
          overheadCostRupees: 500,
          runDate: '2026-11-27',
        },
        prodUser
      )
    ).toThrow(/Insufficient stock/);

    // Verify flour wasn't partially deducted from the rolled-back run
    const flourBal = db
      .prepare("SELECT qty_milli FROM stock_balances WHERE item_type = 'MATERIAL' AND item_id = ?")
      .get(flour.id) as { qty_milli: number };
    expect(flourBal.qty_milli).toBe(60000); // 100 - 40 from run 1, untouched by failed run 2

    // Verify audit adjustment requires reason and updates ledger
    const adj = adjustStock(
      db,
      {
        itemType: 'MATERIAL',
        itemId: spice.id,
        movementType: 'STOCK_ADJUSTMENT',
        qtyDelta: -0.2,
        reason: 'Physical cycle count variance',
      },
      admin
    );
    expect(adj.referenceDoc).toContain('ADJ-');
  });
});
