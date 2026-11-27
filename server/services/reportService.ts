import type { DatabaseSync } from 'node:sqlite';
import { fromMilliQty } from '../../src/shared/decimal.ts';
import { listMaterials, reconcileStock } from './inventoryService.ts';
import { listProductionRuns } from './productionService.ts';
import { listInvoices, listSalesOrders } from './salesService.ts';

export function getDashboardData(db: DatabaseSync) {
  const today = new Date().toISOString().slice(0, 10);
  const monthPrefix = today.slice(0, 7);

  const orders = listSalesOrders(db);
  const invoices = listInvoices(db).filter((i) => i.status === 'POSTED');
  const runs = listProductionRuns(db);
  const materials = listMaterials(db);

  const products = db
    .prepare(
      `SELECT p.*, COALESCE(sb.qty_milli, 0) AS stock_milli
       FROM products p
       LEFT JOIN stock_balances sb ON sb.item_type = 'PRODUCT' AND sb.item_id = p.id
       ORDER BY p.id`
    )
    .all() as Array<{
    id: number;
    sku: string;
    name: string;
    selling_price_paise: number;
    stock_milli: number;
  }>;

  const todayOrders = orders.filter((o) => o.orderDate === today);
  const pendingOrders = orders.filter((o) => o.status === 'SUBMITTED');
  const approvedOrders = orders.filter((o) => o.status === 'APPROVED');

  const todaySalesPaise = invoices
    .filter((i) => i.invoiceDate === today)
    .reduce((sum, i) => sum + i.totalPaise, 0);
  const monthlySalesPaise = invoices
    .filter((i) => i.invoiceDate.startsWith(monthPrefix))
    .reduce((sum, i) => sum + i.totalPaise, 0);

  const totalReceivablesPaise = invoices.reduce((sum, i) => sum + i.outstandingPaise, 0);
  const overdueReceivablesPaise = invoices
    .filter((i) => i.outstandingPaise > 0 && i.dueDate < today)
    .reduce((sum, i) => sum + i.outstandingPaise, 0);

  const productionTodayPackets = runs
    .filter((r) => r.runDate === today)
    .reduce((sum, r) => sum + r.actualGoodPackets, 0);

  const totalProductionPackets = runs.reduce((sum, r) => sum + r.actualGoodPackets, 0);

  const varianceAlerts = runs.flatMap((r) => {
    const alerts: Array<{
      runNumber: string;
      productName: string;
      metric: string;
      variancePct: number;
      status: 'WARNING' | 'CRITICAL';
    }> = [];
    if (r.yieldVarianceStatus !== 'NORMAL') {
      alerts.push({
        runNumber: r.runNumber,
        productName: r.productName,
        metric: 'Yield Output',
        variancePct: r.yieldVarianceBps / 100,
        status: r.yieldVarianceStatus,
      });
    }
    for (const issue of r.issues) {
      if (issue.varianceStatus !== 'NORMAL') {
        alerts.push({
          runNumber: r.runNumber,
          productName: r.productName,
          metric: issue.materialName,
          variancePct: issue.varianceBps / 100,
          status: issue.varianceStatus,
        });
      }
    }
    return alerts;
  });

  const lowStockMaterials = materials.filter((m) => m.isLowStock);
  const latestRun = runs[0] ?? null;

  // Chart series: Product-wise sales
  const productSalesRows = db
    .prepare(
      `SELECT ii.description AS name, SUM(ii.qty_packets) AS packets, SUM(ii.total_paise) AS revenue_paise
       FROM invoice_items ii
       JOIN invoices inv ON inv.id = ii.invoice_id
       WHERE inv.status = 'POSTED'
       GROUP BY ii.product_id, ii.description
       ORDER BY revenue_paise DESC`
    )
    .all() as Array<{ name: string; packets: number; revenue_paise: number }>;

  // Chart series: Raw material consumption vs planned
  const materialConsumptionRows = db
    .prepare(
      `SELECT m.name,
              SUM(pmi.planned_qty_milli) / 1000.0 AS planned,
              SUM(pmi.actual_qty_milli) / 1000.0 AS actual,
              pmi.unit
       FROM production_material_issues pmi
       JOIN materials m ON m.id = pmi.material_id
       WHERE pmi.item_role = 'INGREDIENT'
       GROUP BY m.id, m.name, pmi.unit`
    )
    .all() as Array<{ name: string; planned: number; actual: number; unit: string }>;

  // Chart series: Customer receivables
  const customerReceivables = db
    .prepare(
      `SELECT c.name,
              COALESCE(SUM(inv.total_paise), 0) AS billed_paise,
              COALESCE((SELECT SUM(p.amount_paise) FROM payments p JOIN invoices inv2 ON inv2.id = p.invoice_id WHERE inv2.customer_id = c.id AND inv2.status = 'POSTED'), 0) AS paid_paise
       FROM customers c
       LEFT JOIN invoices inv ON inv.customer_id = c.id AND inv.status = 'POSTED'
       GROUP BY c.id, c.name`
    )
    .all() as Array<{ name: string; billed_paise: number; paid_paise: number }>;

  return {
    kpis: {
      todayOrdersCount: todayOrders.length,
      totalOrdersCount: orders.length,
      pendingOrdersCount: pendingOrders.length,
      approvedOrdersCount: approvedOrders.length,
      todaySalesPaise,
      monthlySalesPaise,
      productionTodayPackets,
      totalProductionPackets,
      totalReceivablesPaise,
      overdueReceivablesPaise,
      varianceAlertsCount: varianceAlerts.length,
      lowStockCount: lowStockMaterials.length,
      latestCostPerPacketMillipaise: latestRun?.costPerPacketMillipaise ?? 0,
      latestProductName: latestRun?.productName ?? 'Murukku 200 g',
      finishedGoodsTotalPackets: products.reduce(
        (sum, p) => sum + Math.floor(fromMilliQty(p.stock_milli)),
        0
      ),
    },
    varianceAlerts,
    lowStockMaterials,
    finishedGoods: products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      sellingPricePaise: p.selling_price_paise,
      stockPackets: Math.floor(fromMilliQty(p.stock_milli)),
    })),
    charts: {
      productSales: productSalesRows.map((r) => ({
        name: r.name,
        packets: r.packets,
        revenueRupees: r.revenue_paise / 100,
      })),
      materialConsumption: materialConsumptionRows,
      customerReceivables: customerReceivables.map((c) => ({
        name: c.name,
        billedRupees: c.billed_paise / 100,
        paidRupees: c.paid_paise / 100,
        outstandingRupees: Math.max(0, c.billed_paise - c.paid_paise) / 100,
      })),
      productionVsSales: products.map((p) => {
        const produced = runs
          .filter((r) => r.productId === p.id)
          .reduce((s, r) => s + r.actualGoodPackets, 0);
        const sold =
          productSalesRows.find((s) => s.name === p.name)?.packets ?? 0;
        return {
          name: p.name,
          produced,
          sold,
          closingStock: Math.floor(fromMilliQty(p.stock_milli)),
        };
      }),
    },
  };
}

export function getAuditorReports(
  db: DatabaseSync,
  filters: { fromDate?: string; toDate?: string } = {}
) {
  const fromDate = filters.fromDate || '2000-01-01';
  const toDate = filters.toDate || '2099-12-31';

  // 1. Sales Register
  const salesRegister = listInvoices(db).filter(
    (inv) => inv.invoiceDate >= fromDate && inv.invoiceDate <= toDate
  );

  // 2. Customer-wise Sales
  const customerWiseSales = db
    .prepare(
      `SELECT c.id, c.code, c.name, c.customer_type, c.state, c.gstin,
              COUNT(inv.id) AS invoice_count,
              COALESCE(SUM(inv.taxable_paise), 0) AS taxable_paise,
              COALESCE(SUM(inv.cgst_paise + inv.sgst_paise + inv.igst_paise), 0) AS tax_paise,
              COALESCE(SUM(inv.total_paise), 0) AS total_paise
       FROM customers c
       LEFT JOIN invoices inv ON inv.customer_id = c.id AND inv.status = 'POSTED'
         AND inv.invoice_date BETWEEN ? AND ?
       GROUP BY c.id
       ORDER BY total_paise DESC`
    )
    .all(fromDate, toDate);

  // 3. Product-wise Sales
  const productWiseSales = db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.hsn_code,
              COALESCE(SUM(ii.qty_packets), 0) AS qty_packets,
              COALESCE(SUM(ii.taxable_paise), 0) AS taxable_paise,
              COALESCE(SUM(ii.cgst_paise + ii.sgst_paise + ii.igst_paise), 0) AS tax_paise,
              COALESCE(SUM(ii.total_paise), 0) AS total_paise
       FROM products p
       LEFT JOIN invoice_items ii ON ii.product_id = p.id
       LEFT JOIN invoices inv ON inv.id = ii.invoice_id AND inv.status = 'POSTED'
         AND inv.invoice_date BETWEEN ? AND ?
       GROUP BY p.id
       ORDER BY total_paise DESC`
    )
    .all(fromDate, toDate);

  // 4. GST Outward Supply Summary (GSTR-1 / GSTR-3B shape)
  const gstSummary = db
    .prepare(
      `SELECT
         supply_type,
         place_of_supply,
         COUNT(*) AS invoice_count,
         COALESCE(SUM(taxable_paise), 0) AS taxable_paise,
         COALESCE(SUM(cgst_paise), 0) AS cgst_paise,
         COALESCE(SUM(sgst_paise), 0) AS sgst_paise,
         COALESCE(SUM(igst_paise), 0) AS igst_paise,
         COALESCE(SUM(total_paise), 0) AS total_paise
       FROM invoices
       WHERE status = 'POSTED' AND invoice_date BETWEEN ? AND ?
       GROUP BY supply_type, place_of_supply`
    )
    .all(fromDate, toDate);

  // 5. Purchase Register
  const purchaseRegister = db
    .prepare(
      `SELECT p.id, p.grn_number, p.purchase_date, p.supplier_invoice_no,
              s.name AS supplier_name, s.gstin AS supplier_gstin,
              m.name AS material_name, m.category, pi.qty_milli, pi.unit,
              pi.rate_paise, pi.amount_paise, pi.batch_no, pi.expiry_date
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       JOIN purchase_items pi ON pi.purchase_id = p.id
       JOIN materials m ON m.id = pi.material_id
       WHERE p.purchase_date BETWEEN ? AND ?
       ORDER BY p.id DESC`
    )
    .all(fromDate, toDate);

  // 6, 7, 8. Stock Summary (Opening + Receipts - Issues - Sales + Adjustments = Closing)
  const materialStockSummary = db
    .prepare(
      `SELECT m.id, m.code, m.name, m.category, m.unit, m.weighted_avg_rate_millipaise, m.reorder_level_milli,
              COALESCE(SUM(CASE WHEN sl.movement_type = 'OPENING_STOCK' THEN sl.qty_delta_milli ELSE 0 END), 0) AS opening_milli,
              COALESCE(SUM(CASE WHEN sl.movement_type = 'PURCHASE_RECEIPT' THEN sl.qty_delta_milli ELSE 0 END), 0) AS receipts_milli,
              COALESCE(SUM(CASE WHEN sl.movement_type IN ('PRODUCTION_ISSUE', 'DAMAGE', 'SCRAP') THEN -sl.qty_delta_milli ELSE 0 END), 0) AS issues_milli,
              COALESCE(SUM(CASE WHEN sl.movement_type = 'STOCK_ADJUSTMENT' THEN sl.qty_delta_milli ELSE 0 END), 0) AS adjustments_milli,
              COALESCE(sb.qty_milli, 0) AS closing_milli
       FROM materials m
       LEFT JOIN stock_ledger sl ON sl.item_type = 'MATERIAL' AND sl.item_id = m.id
       LEFT JOIN stock_balances sb ON sb.item_type = 'MATERIAL' AND sb.item_id = m.id
       GROUP BY m.id
       ORDER BY m.category, m.id`
    )
    .all();

  const finishedGoodsStockSummary = db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.pack_size_grams, p.selling_price_paise,
              COALESCE(SUM(CASE WHEN sl.movement_type = 'OPENING_STOCK' THEN sl.qty_delta_milli ELSE 0 END), 0) AS opening_milli,
              COALESCE(SUM(CASE WHEN sl.movement_type = 'PRODUCTION_OUTPUT' THEN sl.qty_delta_milli ELSE 0 END), 0) AS produced_milli,
              COALESCE(SUM(CASE WHEN sl.movement_type = 'SALES_DISPATCH' THEN -sl.qty_delta_milli ELSE 0 END), 0) AS dispatched_milli,
              COALESCE(SUM(CASE WHEN sl.movement_type IN ('SALES_RETURN', 'STOCK_ADJUSTMENT') THEN sl.qty_delta_milli ELSE 0 END), 0) AS adjustments_milli,
              COALESCE(sb.qty_milli, 0) AS closing_milli
       FROM products p
       LEFT JOIN stock_ledger sl ON sl.item_type = 'PRODUCT' AND sl.item_id = p.id
       LEFT JOIN stock_balances sb ON sb.item_type = 'PRODUCT' AND sb.item_id = p.id
       GROUP BY p.id
       ORDER BY p.id`
    )
    .all();

  // 9. Stock Ledger
  const stockLedger = db
    .prepare(
      `SELECT sl.*,
              CASE
                WHEN sl.item_type = 'MATERIAL' THEN (SELECT name FROM materials WHERE id = sl.item_id)
                ELSE (SELECT name FROM products WHERE id = sl.item_id)
              END AS item_name,
              u.full_name AS user_name
       FROM stock_ledger sl
       JOIN users u ON u.id = sl.user_id
       WHERE date(sl.created_at) BETWEEN ? AND ?
       ORDER BY sl.id DESC
       LIMIT 500`
    )
    .all(fromDate, toDate);

  // 10, 11, 12, 16. Production, Variance & Cost-per-Packet Report
  const productionRuns = listProductionRuns(db).filter(
    (r) => r.runDate >= fromDate && r.runDate <= toDate
  );

  // 13. Payments & Collections
  const payments = db
    .prepare(
      `SELECT p.*, c.name AS customer_name, inv.invoice_number, u.full_name AS recorded_by_name
       FROM payments p
       JOIN customers c ON c.id = p.customer_id
       JOIN invoices inv ON inv.id = p.invoice_id
       JOIN users u ON u.id = p.recorded_by
       WHERE p.payment_date BETWEEN ? AND ?
       ORDER BY p.id DESC`
    )
    .all(fromDate, toDate);

  // 14 & 15. Customer Outstanding & Ageing
  const today = new Date();
  const outstandingInvoices = listInvoices(db).filter(
    (inv) => inv.status === 'POSTED' && inv.outstandingPaise > 0
  );
  const ageingBuckets = outstandingInvoices.map((inv) => {
    const invDate = new Date(inv.invoiceDate);
    const ageDays = Math.max(
      0,
      Math.floor((today.getTime() - invDate.getTime()) / (1000 * 60 * 60 * 24))
    );
    const bucket =
      ageDays <= 30 ? '0-30 Days' : ageDays <= 60 ? '31-60 Days' : ageDays <= 90 ? '61-90 Days' : '90+ Days';
    return {
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      customerName: inv.customerName,
      totalPaise: inv.totalPaise,
      paidPaise: inv.paidPaise,
      outstandingPaise: inv.outstandingPaise,
      ageDays,
      bucket,
    };
  });

  const auditLogs = db
    .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200')
    .all();

  const reconciliation = reconcileStock(db);

  return {
    salesRegister,
    customerWiseSales,
    productWiseSales,
    gstSummary,
    purchaseRegister,
    materialStockSummary,
    finishedGoodsStockSummary,
    stockLedger,
    productionRuns,
    payments,
    ageingBuckets,
    auditLogs,
    reconciliation,
  };
}
