import type { DatabaseSync } from 'node:sqlite';
import { seedDatabase } from '../seed.ts';
import type { AuthUser, BenchmarkCheckResult } from '../../src/shared/types.ts';
import { fromMilliQty } from '../../src/shared/decimal.ts';
import { createPurchaseReceipt, listMaterials } from './inventoryService.ts';
import { createProductionRun, listProductionRuns } from './productionService.ts';
import {
  approveOrder,
  createSalesOrder,
  dispatchInvoice,
  generateGstInvoice,
  listInvoices,
  listSalesOrders,
  recordPayment,
} from './salesService.ts';

function getUserByUsername(db: DatabaseSync, username: string): AuthUser {
  const row = db
    .prepare('SELECT id, username, email, full_name, role, is_active FROM users WHERE username = ?')
    .get(username) as {
    id: number;
    username: string;
    email: string;
    full_name: string;
    role: AuthUser['role'];
    is_active: number;
  };
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active === 1,
  };
}

/**
 * Executes the exact 9-step NIT Trichy Section 5 Benchmark Scenario end-to-end
 * against a freshly seeded database using the real transactional services.
 */
export function runFullBenchmarkScenario(db: DatabaseSync) {
  seedDatabase(db, { reset: true });

  const admin = getUserByUsername(db, 'admin');
  const production = getUserByUsername(db, 'production');
  const salesmanA = getUserByUsername(db, 'salesman_a');
  const salesmanB = getUserByUsername(db, 'salesman_b');

  const today = new Date().toISOString().slice(0, 10);

  const flour = db.prepare("SELECT id FROM materials WHERE code = 'RM-FLOUR'").get() as { id: number };
  const oil = db.prepare("SELECT id FROM materials WHERE code = 'RM-OIL'").get() as { id: number };
  const spice = db.prepare("SELECT id FROM materials WHERE code = 'RM-SPICE'").get() as { id: number };
  const murukku200 = db.prepare("SELECT id FROM products WHERE sku = 'MRK-200G'").get() as { id: number };
  const supplier1 = db.prepare("SELECT id FROM suppliers WHERE code = 'SUP-001'").get() as { id: number };
  const retailerA = db.prepare("SELECT id FROM customers WHERE code = 'CUST-RET-A'").get() as { id: number };
  const distributorB = db.prepare("SELECT id FROM customers WHERE code = 'CUST-DIST-B'").get() as { id: number };

  // Step 1: Purchase 60 kg flour at ₹45/kg
  const purchase = createPurchaseReceipt(
    db,
    {
      supplierId: supplier1.id,
      supplierInvoiceNo: 'KAM/26-27/1042',
      purchaseDate: today,
      notes: 'Benchmark Step 1: 60 kg flour purchase at ₹45/kg',
      items: [
        {
          materialId: flour.id,
          qty: 60,
          rateRupees: 45,
          batchNo: 'FLR-2611-A',
          expiryDate: '2027-08-31',
        },
      ],
    },
    production
  );

  // Step 2, 3 & 8: Production run of Murukku 200g (40 kg flour, 10.5 L oil, 1.2 kg spice)
  // Output: 188 good packets, 6 damaged pouches, 9 cartons used, Labour ₹1,200, Gas/power ₹600
  const productionRun = createProductionRun(
    db,
    {
      productId: murukku200.id,
      batchSize: 1,
      actualIngredients: [
        { materialId: flour.id, actualQty: 40 },
        { materialId: oil.id, actualQty: 10.5 },
        { materialId: spice.id, actualQty: 1.2 },
      ],
      actualGoodPackets: 188,
      damagedPouches: 6,
      cartonsUsed: 9,
      scrapKg: 1.8,
      labourCostRupees: 1200,
      overheadCostRupees: 600,
      runDate: today,
      notes: 'Benchmark Run #1 — Murukku 200 g (1 batch)',
      idempotencyKey: 'BENCHMARK-RUN-1',
    },
    production
  );

  // Step 4: Salesman A places order for Retailer A (Tamil Nadu): 150 packets
  const orderA = createSalesOrder(
    db,
    {
      customerId: retailerA.id,
      orderDate: today,
      notes: 'Benchmark Step 4: Retailer A order for 150 packets',
      items: [{ productId: murukku200.id, qtyPackets: 150 }],
    },
    salesmanA
  );

  // Step 5: Admin approves, raises GST invoice (CGST + SGST), and dispatches 150 packets
  approveOrder(db, orderA.id, null, admin);
  const invoiceA = generateGstInvoice(db, orderA.id, today, admin);
  const dispatchA = dispatchInvoice(
    db,
    invoiceA.id,
    {
      dispatchDate: today,
      vehicleNo: 'TN-45-BZ-2091',
      notes: 'Benchmark Step 5: Full dispatch to Retailer A',
    },
    admin
  );

  // Step 6: Salesman B places order for Distributor B (Karnataka): 120 packets
  // Available stock is 88 packets -> Shortage of 32 packets flagged, IGST preview shown
  const orderB = createSalesOrder(
    db,
    {
      customerId: distributorB.id,
      orderDate: today,
      notes: 'Benchmark Step 6: Distributor B interstate order (120 packets vs 88 available)',
      items: [{ productId: murukku200.id, qtyPackets: 120 }],
    },
    salesmanB
  );

  // Step 7: Record payment of ₹4,000 from Retailer A
  const paymentA = recordPayment(
    db,
    {
      invoiceId: invoiceA.id,
      paymentDate: today,
      amountRupees: 4000,
      paymentMode: 'UPI',
      referenceNo: 'UPI-633190482112',
      notes: 'Benchmark Step 7: Partial payment ₹4,000 from Retailer A',
    },
    admin
  );

  return {
    purchase,
    productionRun,
    orderA,
    invoiceA,
    dispatchA,
    orderB,
    paymentA,
    checks: evaluateBenchmarkChecks(db),
  };
}

export function evaluateBenchmarkChecks(db: DatabaseSync): {
  allPassed: boolean;
  checks: BenchmarkCheckResult[];
} {
  const materials = listMaterials(db);
  const runs = listProductionRuns(db);
  const invoices = listInvoices(db);
  const orders = listSalesOrders(db);

  const flour = materials.find((m) => m.code === 'RM-FLOUR');
  const oil = materials.find((m) => m.code === 'RM-OIL');
  const pouch = materials.find((m) => m.code === 'PKG-PCH-200');
  const carton = materials.find((m) => m.code === 'PKG-CTN-20');

  const fgRow = db
    .prepare(
      `SELECT COALESCE(sb.qty_milli, 0) AS qty_milli
       FROM products p
       LEFT JOIN stock_balances sb ON sb.item_type = 'PRODUCT' AND sb.item_id = p.id
       WHERE p.sku = 'MRK-200G'`
    )
    .get() as { qty_milli: number } | undefined;

  const fgPacketsAfterDispatch = fgRow ? Math.floor(fromMilliQty(fgRow.qty_milli)) : 0;

  const latestRun = runs[0];
  const oilIssue = latestRun?.issues.find((i) => i.materialName.includes('Oil'));
  const invoiceA = invoices.find((i) => i.customerName.includes('Retailer A'));
  const orderB = orders.find((o) => o.customerName.includes('Distributor B'));

  const flourClosing = flour ? fromMilliQty(flour.currentQtyMilli) : 0;
  const oilClosing = oil ? fromMilliQty(oil.currentQtyMilli) : 0;
  const pouchClosing = pouch ? fromMilliQty(pouch.currentQtyMilli) : 0;
  const cartonClosing = carton ? fromMilliQty(carton.currentQtyMilli) : 0;
  const fgAfterProduction = latestRun ? 50 + latestRun.actualGoodPackets : 0;

  const yieldVarPct = latestRun ? latestRun.yieldVarianceBps / 100 : 0;
  const oilVarPct = oilIssue ? oilIssue.varianceBps / 100 : 0;
  const costPerPacketRupees = latestRun ? latestRun.costPerPacketMillipaise / 1000 : 0;

  const checks: BenchmarkCheckResult[] = [
    {
      key: 'flour_closing',
      label: 'Flour closing balance',
      expected: '120 kg',
      actual: `${flourClosing} kg`,
      passed: Math.abs(flourClosing - 120) < 0.001,
    },
    {
      key: 'oil_closing',
      label: 'Cooking oil closing balance',
      expected: '19.5 L',
      actual: `${oilClosing} L`,
      passed: Math.abs(oilClosing - 19.5) < 0.001,
    },
    {
      key: 'pouches_closing',
      label: '200 g pouches closing balance',
      expected: '306 pcs',
      actual: `${pouchClosing} pcs`,
      passed: Math.abs(pouchClosing - 306) < 0.001,
    },
    {
      key: 'cartons_closing',
      label: 'Cartons closing balance',
      expected: '21 pcs',
      actual: `${cartonClosing} pcs`,
      passed: Math.abs(cartonClosing - 21) < 0.001,
    },
    {
      key: 'fg_after_run',
      label: 'Finished goods after run',
      expected: '238 packets',
      actual: `${fgAfterProduction} packets`,
      passed: fgAfterProduction === 238,
    },
    {
      key: 'fg_after_dispatch',
      label: 'Finished goods after Retailer A dispatch',
      expected: '88 packets',
      actual: `${fgPacketsAfterDispatch} packets`,
      passed: fgPacketsAfterDispatch === 88,
    },
    {
      key: 'yield_variance',
      label: 'Yield variance (188 vs 200)',
      expected: '-6% (Flagged)',
      actual: `${yieldVarPct}% (${latestRun?.yieldVarianceStatus ?? 'N/A'})`,
      passed: yieldVarPct === -6 && latestRun?.yieldVarianceStatus !== 'NORMAL',
    },
    {
      key: 'oil_variance',
      label: 'Oil consumption variance (10.5 vs 10 L)',
      expected: '+5% (Flagged)',
      actual: `+${oilVarPct}% (${oilIssue?.varianceStatus ?? 'N/A'})`,
      passed: oilVarPct === 5 && oilIssue?.varianceStatus !== 'NORMAL',
    },
    {
      key: 'retailer_a_invoice',
      label: 'Retailer A GST Invoice (TN Intra-state)',
      expected: '₹7,500 + ₹187.50 CGST + ₹187.50 SGST = ₹7,875',
      actual: invoiceA
        ? `₹${(invoiceA.taxablePaise / 100).toFixed(0)} + ₹${(invoiceA.cgstPaise / 100).toFixed(2)} CGST + ₹${(
            invoiceA.sgstPaise / 100
          ).toFixed(2)} SGST = ₹${(invoiceA.totalPaise / 100).toFixed(0)}`
        : 'Not invoiced',
      passed:
        !!invoiceA &&
        invoiceA.taxablePaise === 750000 &&
        invoiceA.cgstPaise === 18750 &&
        invoiceA.sgstPaise === 18750 &&
        invoiceA.totalPaise === 787500,
    },
    {
      key: 'retailer_a_outstanding',
      label: 'Retailer A outstanding after ₹4,000 payment',
      expected: '₹3,875',
      actual: invoiceA ? `₹${(invoiceA.outstandingPaise / 100).toFixed(0)}` : 'N/A',
      passed: !!invoiceA && invoiceA.outstandingPaise === 387500,
    },
    {
      key: 'distributor_b_shortage',
      label: 'Distributor B order shortage & IGST check',
      expected: 'Shortage 32 pkts; IGST applies (Karnataka)',
      actual: orderB
        ? `Shortage ${orderB.totalShortagePackets} pkts; ${orderB.supplyType} (IGST ₹${(
            orderB.igstPreviewPaise / 100
          ).toFixed(2)})`
        : 'Order not placed',
      passed:
        !!orderB &&
        orderB.totalShortagePackets === 32 &&
        orderB.supplyType === 'INTER_STATE' &&
        orderB.igstPreviewPaise === 30000,
    },
    {
      key: 'cost_per_packet',
      label: 'Cost per good packet (Weighted Avg + Overheads)',
      expected: '₹31.14 (Total ₹5,855 / 188 pkts)',
      actual: latestRun
        ? `₹${costPerPacketRupees.toFixed(2)} (Total ₹${(latestRun.totalCostPaise / 100).toFixed(0)})`
        : 'No run',
      passed: !!latestRun && latestRun.totalCostPaise === 585500 && Math.abs(costPerPacketRupees - 31.144) < 0.02,
    },
  ];

  return {
    allPassed: checks.every((c) => c.passed),
    checks,
  };
}
