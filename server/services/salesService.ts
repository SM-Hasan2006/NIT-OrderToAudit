import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from '../db.ts';
import {
  calculateGstBreakdown,
  fromMilliQty,
  paiseToMillipaise,
  toMilliQty,
  toPaise,
} from '../../src/shared/decimal.ts';
import type { AuthUser, InvoiceDto, SalesOrderDto } from '../../src/shared/types.ts';
import { recordStockMovement, writeAuditLog } from './inventoryService.ts';

function getFactoryState(db: DatabaseSync): string {
  const row = db
    .prepare("SELECT value FROM system_settings WHERE key = 'factory_state'")
    .get() as { value: string } | undefined;
  return row?.value ?? 'Tamil Nadu';
}

function getCurrentFinancialYear(db: DatabaseSync): string {
  const row = db
    .prepare("SELECT value FROM system_settings WHERE key = 'financial_year'")
    .get() as { value: string } | undefined;
  return row?.value ?? '2026-27';
}

export function createSalesOrder(
  db: DatabaseSync,
  input: {
    customerId: number;
    orderDate: string;
    notes?: string;
    clientOfflineId?: string;
    items: Array<{ productId: number; qtyPackets: number }>;
  },
  user: AuthUser
): SalesOrderDto {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one product must be added to the order.');
  }

  return runInTransaction(db, () => {
    if (input.clientOfflineId) {
      const existing = db
        .prepare('SELECT id FROM sales_orders WHERE client_offline_id = ?')
        .get(input.clientOfflineId) as { id: number } | undefined;
      if (existing) {
        return getOrderById(db, existing.id)!;
      }
    }

    const customer = db
      .prepare('SELECT id, name, state FROM customers WHERE id = ?')
      .get(input.customerId) as { id: number; name: string; state: string } | undefined;
    if (!customer) {
      throw new Error('Customer not found.');
    }

    const factoryState = getFactoryState(db);
    const seqRow = db.prepare('SELECT COUNT(*) as cnt FROM sales_orders').get() as { cnt: number };
    const orderNumber = `SO-2627-${String(seqRow.cnt + 1).padStart(4, '0')}`;

    let subtotalPaise = 0;
    let totalTaxPaise = 0;
    const resolvedItems = input.items.map((item) => {
      if (!Number.isInteger(item.qtyPackets) || item.qtyPackets <= 0) {
        throw new Error('Order quantity must be a positive whole number of packets.');
      }
      const product = db
        .prepare('SELECT id, name, selling_price_paise, gst_rate_bps FROM products WHERE id = ? AND is_active = 1')
        .get(item.productId) as
        | { id: number; name: string; selling_price_paise: number; gst_rate_bps: number }
        | undefined;
      if (!product) {
        throw new Error(`Active product #${item.productId} not found.`);
      }

      const customPrice = db
        .prepare('SELECT custom_price_paise FROM customer_price_lists WHERE customer_id = ? AND product_id = ?')
        .get(input.customerId, item.productId) as { custom_price_paise: number } | undefined;

      const unitPricePaise = customPrice ? customPrice.custom_price_paise : product.selling_price_paise;
      const lineTaxable = unitPricePaise * item.qtyPackets;
      const gst = calculateGstBreakdown(lineTaxable, product.gst_rate_bps, customer.state, factoryState);

      subtotalPaise += lineTaxable;
      totalTaxPaise += gst.totalTaxPaise;

      return {
        productId: item.productId,
        qtyPackets: item.qtyPackets,
        unitPricePaise,
        gstRateBps: product.gst_rate_bps,
        lineTotalPaise: lineTaxable,
      };
    });

    const totalPaise = subtotalPaise + totalTaxPaise;
    const orderInsert = db
      .prepare(
        `INSERT INTO sales_orders (
          order_number, customer_id, salesman_id, order_date, status,
          subtotal_paise, tax_paise, total_paise, notes, client_offline_id
        ) VALUES (?, ?, ?, ?, 'SUBMITTED', ?, ?, ?, ?, ?)`
      )
      .run(
        orderNumber,
        input.customerId,
        user.id,
        input.orderDate,
        subtotalPaise,
        totalTaxPaise,
        totalPaise,
        input.notes ?? null,
        input.clientOfflineId ?? null
      );
    const orderId = Number(orderInsert.lastInsertRowid);

    const insertItem = db.prepare(
      `INSERT INTO sales_order_items (order_id, product_id, qty_packets, unit_price_paise, gst_rate_bps, line_total_paise)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const item of resolvedItems) {
      insertItem.run(
        orderId,
        item.productId,
        item.qtyPackets,
        item.unitPricePaise,
        item.gstRateBps,
        item.lineTotalPaise
      );
    }

    writeAuditLog(db, user, 'CREATE_SALES_ORDER', 'SALES_ORDER', orderId, null, {
      orderNumber,
      customerId: input.customerId,
      totalPaise,
      items: resolvedItems,
    });

    return getOrderById(db, orderId)!;
  });
}

export function approveOrder(
  db: DatabaseSync,
  orderId: number,
  edits: {
    items?: Array<{ productId: number; qtyPackets: number; unitPricePaise?: number }>;
  } | null,
  adminUser: AuthUser
): SalesOrderDto {
  return runInTransaction(db, () => {
    const order = getOrderById(db, orderId);
    if (!order) throw new Error('Order not found.');
    if (order.status !== 'SUBMITTED') {
      throw new Error(`Order ${order.orderNumber} cannot be approved from status ${order.status}.`);
    }

    const factoryState = getFactoryState(db);

    if (edits?.items && edits.items.length > 0) {
      let newSub = 0;
      let newTax = 0;
      for (const editItem of edits.items) {
        if (editItem.qtyPackets <= 0) {
          throw new Error('Quantity must be greater than zero.');
        }
        const existingItem = order.items.find((i) => i.productId === editItem.productId);
        if (!existingItem) continue;
        const unitPricePaise = editItem.unitPricePaise ?? existingItem.unitPricePaise;
        const lineTotalPaise = unitPricePaise * editItem.qtyPackets;
        const gst = calculateGstBreakdown(
          lineTotalPaise,
          existingItem.gstRateBps,
          order.customerState,
          factoryState
        );
        newSub += lineTotalPaise;
        newTax += gst.totalTaxPaise;
        db.prepare(
          `UPDATE sales_order_items
           SET qty_packets = ?, unit_price_paise = ?, line_total_paise = ?
           WHERE order_id = ? AND product_id = ?`
        ).run(editItem.qtyPackets, unitPricePaise, lineTotalPaise, orderId, editItem.productId);
      }
      db.prepare(
        'UPDATE sales_orders SET subtotal_paise = ?, tax_paise = ?, total_paise = ? WHERE id = ?'
      ).run(newSub, newTax, newSub + newTax, orderId);
    }

    // Re-check stock availability after edits
    const refreshed = getOrderById(db, orderId)!;
    if (refreshed.hasStockShortage) {
      const shortageDetails = refreshed.items
        .filter((i) => i.shortagePackets > 0)
        .map(
          (i) =>
            `${i.productName}: ordered ${i.qtyPackets} pkts, available ${i.availableStockPackets} pkts (shortage ${i.shortagePackets} pkts)`
        )
        .join('; ');
      throw new Error(
        `Insufficient finished-goods stock to approve: ${shortageDetails}. Reduce quantity or run production first.`
      );
    }

    db.prepare(
      `UPDATE sales_orders
       SET status = 'APPROVED', approved_by = ?, approved_at = datetime('now')
       WHERE id = ?`
    ).run(adminUser.id, orderId);

    writeAuditLog(db, adminUser, 'APPROVE_ORDER', 'SALES_ORDER', orderId, { status: 'SUBMITTED' }, {
      status: 'APPROVED',
    });

    return getOrderById(db, orderId)!;
  });
}

export function rejectOrder(
  db: DatabaseSync,
  orderId: number,
  reason: string,
  adminUser: AuthUser
): SalesOrderDto {
  if (!reason || reason.trim().length < 3) {
    throw new Error('Rejection reason is required.');
  }
  return runInTransaction(db, () => {
    const order = getOrderById(db, orderId);
    if (!order) throw new Error('Order not found.');
    if (order.status !== 'SUBMITTED') {
      throw new Error(`Order ${order.orderNumber} cannot be rejected from status ${order.status}.`);
    }
    db.prepare(
      `UPDATE sales_orders SET status = 'REJECTED', rejection_reason = ? WHERE id = ?`
    ).run(reason.trim(), orderId);

    writeAuditLog(db, adminUser, 'REJECT_ORDER', 'SALES_ORDER', orderId, { status: 'SUBMITTED' }, {
      status: 'REJECTED',
      reason: reason.trim(),
    });

    return getOrderById(db, orderId)!;
  });
}

export function generateGstInvoice(
  db: DatabaseSync,
  orderId: number,
  invoiceDate: string,
  adminUser: AuthUser
): InvoiceDto {
  return runInTransaction(db, () => {
    const order = getOrderById(db, orderId);
    if (!order) throw new Error('Order not found.');
    if (order.status !== 'APPROVED') {
      throw new Error(
        `Order ${order.orderNumber} must be APPROVED before generating an invoice (current: ${order.status}).`
      );
    }
    if (order.hasStockShortage) {
      throw new Error(
        `Cannot invoice ${order.orderNumber}: insufficient finished goods stock (shortage of ${order.totalShortagePackets} packets).`
      );
    }

    const factoryState = getFactoryState(db);
    const fy = getCurrentFinancialYear(db);

    const seqRow = db
      .prepare('SELECT last_seq FROM invoice_sequences WHERE financial_year = ?')
      .get(fy) as { last_seq: number } | undefined;
    const nextSeq = (seqRow?.last_seq ?? 0) + 1;
    db.prepare(
      `INSERT INTO invoice_sequences (financial_year, last_seq) VALUES (?, ?)
       ON CONFLICT(financial_year) DO UPDATE SET last_seq = excluded.last_seq`
    ).run(fy, nextSeq);

    const invoiceNumber = `NX/${fy}/${String(nextSeq).padStart(4, '0')}`;
    const dueDateObj = new Date(invoiceDate);
    dueDateObj.setDate(dueDateObj.getDate() + 15);
    const dueDate = dueDateObj.toISOString().slice(0, 10);

    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let totalAmount = 0;

    const computedLines = order.items.map((item) => {
      const product = db
        .prepare('SELECT hsn_code, name FROM products WHERE id = ?')
        .get(item.productId) as { hsn_code: string; name: string };
      const gst = calculateGstBreakdown(
        item.lineTotalPaise,
        item.gstRateBps,
        order.customerState,
        factoryState
      );
      totalTaxable += item.lineTotalPaise;
      totalCgst += gst.cgstPaise;
      totalSgst += gst.sgstPaise;
      totalIgst += gst.igstPaise;
      totalAmount += gst.totalPaise;
      return {
        ...item,
        hsnCode: product.hsn_code,
        description: product.name,
        ...gst,
      };
    });

    const supplyType =
      order.customerState.trim().toLowerCase() === factoryState.trim().toLowerCase()
        ? 'INTRA_STATE'
        : 'INTER_STATE';

    const invRes = db
      .prepare(
        `INSERT INTO invoices (
          invoice_number, financial_year, order_id, customer_id, invoice_date, due_date,
          place_of_supply, supply_type, taxable_paise, cgst_paise, sgst_paise, igst_paise,
          total_paise, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?)`
      )
      .run(
        invoiceNumber,
        fy,
        orderId,
        order.customerId,
        invoiceDate,
        dueDate,
        order.customerState,
        supplyType,
        totalTaxable,
        totalCgst,
        totalSgst,
        totalIgst,
        totalAmount,
        adminUser.id
      );
    const invoiceId = Number(invRes.lastInsertRowid);

    const insertLine = db.prepare(
      `INSERT INTO invoice_items (
        invoice_id, product_id, hsn_code, description, qty_packets, rate_paise,
        taxable_paise, gst_rate_bps, cgst_paise, sgst_paise, igst_paise, total_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const line of computedLines) {
      insertLine.run(
        invoiceId,
        line.productId,
        line.hsnCode,
        line.description,
        line.qtyPackets,
        line.unitPricePaise,
        line.lineTotalPaise,
        line.gstRateBps,
        line.cgstPaise,
        line.sgstPaise,
        line.igstPaise,
        line.totalPaise
      );
    }

    db.prepare("UPDATE sales_orders SET status = 'INVOICED' WHERE id = ?").run(orderId);

    writeAuditLog(db, adminUser, 'POST_GST_INVOICE', 'INVOICE', invoiceId, null, {
      invoiceNumber,
      supplyType,
      placeOfSupply: order.customerState,
      taxablePaise: totalTaxable,
      cgstPaise: totalCgst,
      sgstPaise: totalSgst,
      igstPaise: totalIgst,
      totalPaise: totalAmount,
    });

    return getInvoiceById(db, invoiceId)!;
  });
}

export function dispatchInvoice(
  db: DatabaseSync,
  invoiceId: number,
  input: {
    dispatchDate: string;
    vehicleNo?: string;
    notes?: string;
    items?: Array<{ productId: number; qtyPackets: number }>;
  },
  adminUser: AuthUser
) {
  return runInTransaction(db, () => {
    const invoice = getInvoiceById(db, invoiceId);
    if (!invoice) throw new Error('Invoice not found.');
    if (invoice.status !== 'POSTED') {
      throw new Error('Cannot dispatch a cancelled invoice.');
    }

    const itemsToDispatch =
      input.items && input.items.length > 0
        ? input.items
        : invoice.items.map((i) => ({ productId: i.productId, qtyPackets: i.qtyPackets }));

    // Check remaining undispatched quantities per product
    const alreadyDispatchedRows = db
      .prepare(
        `SELECT di.product_id, COALESCE(SUM(di.qty_packets), 0) AS qty
         FROM dispatch_items di
         JOIN dispatches d ON d.id = di.dispatch_id
         WHERE d.invoice_id = ?
         GROUP BY di.product_id`
      )
      .all(invoiceId) as Array<{ product_id: number; qty: number }>;

    const alreadyMap = new Map(alreadyDispatchedRows.map((r) => [r.product_id, r.qty]));

    const seqRow = db.prepare('SELECT COUNT(*) as cnt FROM dispatches').get() as { cnt: number };
    const dispatchNumber = `DSP-2627-${String(seqRow.cnt + 1).padStart(4, '0')}`;

    const dspRes = db
      .prepare(
        `INSERT INTO dispatches (dispatch_number, invoice_id, order_id, dispatch_date, vehicle_no, notes, dispatched_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        dispatchNumber,
        invoiceId,
        invoice.orderId,
        input.dispatchDate,
        input.vehicleNo ?? null,
        input.notes ?? null,
        adminUser.id
      );
    const dispatchId = Number(dspRes.lastInsertRowid);

    const insertDspItem = db.prepare(
      'INSERT INTO dispatch_items (dispatch_id, product_id, qty_packets) VALUES (?, ?, ?)'
    );

    let totalOrdered = 0;
    let totalDispatchedAfter = 0;

    for (const invItem of invoice.items) {
      totalOrdered += invItem.qtyPackets;
      const prevDispatched = alreadyMap.get(invItem.productId) ?? 0;
      const req = itemsToDispatch.find((x) => x.productId === invItem.productId);
      const qtyNow = req ? req.qtyPackets : 0;

      if (qtyNow < 0) throw new Error('Dispatch quantity cannot be negative.');
      if (prevDispatched + qtyNow > invItem.qtyPackets) {
        throw new Error(
          `Cannot dispatch ${qtyNow} packets of ${invItem.description}: exceeds invoiced quantity.`
        );
      }

      if (qtyNow > 0) {
        insertDspItem.run(dispatchId, invItem.productId, qtyNow);
        recordStockMovement(db, {
          itemType: 'PRODUCT',
          itemId: invItem.productId,
          movementType: 'SALES_DISPATCH',
          qtyDeltaMilli: -toMilliQty(qtyNow),
          unit: 'packet',
          unitCostMillipaise: paiseToMillipaise(invItem.ratePaise),
          referenceType: 'DISPATCH',
          referenceId: dispatchId,
          referenceDoc: dispatchNumber,
          reason: `Dispatched against ${invoice.invoiceNumber} (${invoice.customerName})`,
          userId: adminUser.id,
        });
      }

      totalDispatchedAfter += prevDispatched + qtyNow;
    }

    const nextOrderStatus =
      totalDispatchedAfter >= totalOrdered ? 'DISPATCHED' : 'PARTIALLY_DISPATCHED';
    db.prepare('UPDATE sales_orders SET status = ? WHERE id = ?').run(
      nextOrderStatus,
      invoice.orderId
    );

    writeAuditLog(db, adminUser, 'RECORD_DISPATCH', 'DISPATCH', dispatchId, null, {
      dispatchNumber,
      invoiceNumber: invoice.invoiceNumber,
      nextOrderStatus,
      totalDispatchedAfter,
    });

    return {
      dispatchId,
      dispatchNumber,
      orderStatus: nextOrderStatus,
    };
  });
}

export function cancelInvoiceWithCreditNote(
  db: DatabaseSync,
  invoiceId: number,
  reason: string,
  adminUser: AuthUser
) {
  if (!reason || reason.trim().length < 3) {
    throw new Error('Cancellation reason is required to issue a Credit Note.');
  }

  return runInTransaction(db, () => {
    const invoice = getInvoiceById(db, invoiceId);
    if (!invoice) throw new Error('Invoice not found.');
    if (invoice.status === 'CANCELLED') {
      throw new Error('Invoice is already cancelled.');
    }

    const seqRow = db.prepare('SELECT COUNT(*) as cnt FROM credit_notes').get() as { cnt: number };
    const creditNoteNumber = `CN/${invoice.financialYear}/${String(seqRow.cnt + 1).padStart(4, '0')}`;

    const cnRes = db
      .prepare(
        `INSERT INTO credit_notes (credit_note_number, invoice_id, reason, amount_paise, created_by)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(creditNoteNumber, invoiceId, reason.trim(), invoice.totalPaise, adminUser.id);
    const creditNoteId = Number(cnRes.lastInsertRowid);

    db.prepare("UPDATE invoices SET status = 'CANCELLED' WHERE id = ?").run(invoiceId);

    // If stock was dispatched against this invoice, reverse it via SALES_RETURN
    const dispatchedRows = db
      .prepare(
        `SELECT di.product_id, COALESCE(SUM(di.qty_packets), 0) AS qty
         FROM dispatch_items di
         JOIN dispatches d ON d.id = di.dispatch_id
         WHERE d.invoice_id = ?
         GROUP BY di.product_id`
      )
      .all(invoiceId) as Array<{ product_id: number; qty: number }>;

    for (const row of dispatchedRows) {
      if (row.qty > 0) {
        const item = invoice.items.find((i) => i.productId === row.product_id);
        recordStockMovement(db, {
          itemType: 'PRODUCT',
          itemId: row.product_id,
          movementType: 'SALES_RETURN',
          qtyDeltaMilli: toMilliQty(row.qty),
          unit: 'packet',
          unitCostMillipaise: paiseToMillipaise(item?.ratePaise ?? 0),
          referenceType: 'CREDIT_NOTE',
          referenceId: creditNoteId,
          referenceDoc: creditNoteNumber,
          reason: `Reversal for cancelled invoice ${invoice.invoiceNumber}: ${reason.trim()}`,
          userId: adminUser.id,
        });
      }
    }

    writeAuditLog(
      db,
      adminUser,
      'CANCEL_INVOICE_CREDIT_NOTE',
      'INVOICE',
      invoiceId,
      { status: 'POSTED' },
      { status: 'CANCELLED', creditNoteNumber, reason: reason.trim() }
    );

    return {
      creditNoteId,
      creditNoteNumber,
    };
  });
}

export function recordPayment(
  db: DatabaseSync,
  input: {
    invoiceId: number;
    paymentDate: string;
    amountRupees: number;
    paymentMode: 'UPI' | 'NEFT' | 'RTGS' | 'CHEQUE' | 'CASH';
    referenceNo: string;
    notes?: string;
  },
  adminUser: AuthUser
) {
  if (input.amountRupees <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  return runInTransaction(db, () => {
    const invoice = getInvoiceById(db, input.invoiceId);
    if (!invoice) throw new Error('Invoice not found.');
    if (invoice.status !== 'POSTED') {
      throw new Error('Cannot record payment against a cancelled invoice.');
    }

    const amountPaise = toPaise(input.amountRupees);
    if (amountPaise > invoice.outstandingPaise) {
      throw new Error(
        `Over-allocation prevented: payment ₹${input.amountRupees.toFixed(
          2
        )} exceeds invoice outstanding ₹${(invoice.outstandingPaise / 100).toFixed(2)}.`
      );
    }

    const seqRow = db.prepare('SELECT COUNT(*) as cnt FROM payments').get() as { cnt: number };
    const receiptNumber = `RCPT-2627-${String(seqRow.cnt + 1).padStart(4, '0')}`;

    const payRes = db
      .prepare(
        `INSERT INTO payments (receipt_number, customer_id, invoice_id, payment_date, amount_paise, payment_mode, reference_no, notes, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        receiptNumber,
        invoice.customerId,
        input.invoiceId,
        input.paymentDate,
        amountPaise,
        input.paymentMode,
        input.referenceNo,
        input.notes ?? null,
        adminUser.id
      );

    const paymentId = Number(payRes.lastInsertRowid);
    const newOutstandingPaise = invoice.outstandingPaise - amountPaise;

    writeAuditLog(db, adminUser, 'RECORD_PAYMENT', 'PAYMENT', paymentId, null, {
      receiptNumber,
      invoiceNumber: invoice.invoiceNumber,
      amountPaise,
      newOutstandingPaise,
    });

    return {
      paymentId,
      receiptNumber,
      amountPaise,
      outstandingPaise: newOutstandingPaise,
    };
  });
}

export function listSalesOrders(db: DatabaseSync, salesmanIdFilter?: number): SalesOrderDto[] {
  const rows = salesmanIdFilter
    ? (db
        .prepare(
          `SELECT so.*, c.name AS customer_name, c.customer_type, c.state AS customer_state, c.gstin AS customer_gstin,
                  u.full_name AS salesman_name, inv.id AS invoice_id, inv.invoice_number
           FROM sales_orders so
           JOIN customers c ON c.id = so.customer_id
           JOIN users u ON u.id = so.salesman_id
           LEFT JOIN invoices inv ON inv.order_id = so.id
           WHERE so.salesman_id = ?
           ORDER BY so.id DESC`
        )
        .all(salesmanIdFilter) as Array<Record<string, unknown>>)
    : (db
        .prepare(
          `SELECT so.*, c.name AS customer_name, c.customer_type, c.state AS customer_state, c.gstin AS customer_gstin,
                  u.full_name AS salesman_name, inv.id AS invoice_id, inv.invoice_number
           FROM sales_orders so
           JOIN customers c ON c.id = so.customer_id
           JOIN users u ON u.id = so.salesman_id
           LEFT JOIN invoices inv ON inv.order_id = so.id
           ORDER BY so.id DESC`
        )
        .all() as Array<Record<string, unknown>>);

  const factoryState = getFactoryState(db);
  return rows.map((r) => hydrateOrder(db, r, factoryState));
}

export function getOrderById(db: DatabaseSync, orderId: number): SalesOrderDto | null {
  const row = db
    .prepare(
      `SELECT so.*, c.name AS customer_name, c.customer_type, c.state AS customer_state, c.gstin AS customer_gstin,
              u.full_name AS salesman_name, inv.id AS invoice_id, inv.invoice_number
       FROM sales_orders so
       JOIN customers c ON c.id = so.customer_id
       JOIN users u ON u.id = so.salesman_id
       LEFT JOIN invoices inv ON inv.order_id = so.id
       WHERE so.id = ?`
    )
    .get(orderId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return hydrateOrder(db, row, getFactoryState(db));
}

function hydrateOrder(
  db: DatabaseSync,
  r: Record<string, unknown>,
  factoryState: string
): SalesOrderDto {
  const itemRows = db
    .prepare(
      `SELECT soi.*, p.name AS product_name, p.sku, COALESCE(sb.qty_milli, 0) AS stock_milli
       FROM sales_order_items soi
       JOIN products p ON p.id = soi.product_id
       LEFT JOIN stock_balances sb ON sb.item_type = 'PRODUCT' AND sb.item_id = p.id
       WHERE soi.order_id = ?
       ORDER BY soi.id`
    )
    .all(Number(r.id)) as Array<{
    id: number;
    product_id: number;
    product_name: string;
    sku: string;
    qty_packets: number;
    unit_price_paise: number;
    gst_rate_bps: number;
    line_total_paise: number;
    stock_milli: number;
  }>;

  const customerState = String(r.customer_state);
  let cgstPreview = 0;
  let sgstPreview = 0;
  let igstPreview = 0;
  let totalShortage = 0;

  const items = itemRows.map((i) => {
    const avail = Math.floor(fromMilliQty(i.stock_milli));
    const shortage = Math.max(0, i.qty_packets - avail);
    totalShortage += shortage;

    const gst = calculateGstBreakdown(i.line_total_paise, i.gst_rate_bps, customerState, factoryState);
    cgstPreview += gst.cgstPaise;
    sgstPreview += gst.sgstPaise;
    igstPreview += gst.igstPaise;

    return {
      id: i.id,
      productId: i.product_id,
      productName: i.product_name,
      sku: i.sku,
      qtyPackets: i.qty_packets,
      unitPricePaise: i.unit_price_paise,
      gstRateBps: i.gst_rate_bps,
      lineTotalPaise: i.line_total_paise,
      availableStockPackets: avail,
      shortagePackets: shortage,
    };
  });

  const supplyType =
    customerState.trim().toLowerCase() === factoryState.trim().toLowerCase()
      ? 'INTRA_STATE'
      : 'INTER_STATE';

  return {
    id: Number(r.id),
    orderNumber: String(r.order_number),
    customerId: Number(r.customer_id),
    customerName: String(r.customer_name),
    customerType: String(r.customer_type) as 'RETAILER' | 'DISTRIBUTOR',
    customerState,
    customerGstin: String(r.customer_gstin),
    salesmanId: Number(r.salesman_id),
    salesmanName: String(r.salesman_name),
    orderDate: String(r.order_date),
    status: String(r.status) as SalesOrderDto['status'],
    subtotalPaise: Number(r.subtotal_paise),
    cgstPreviewPaise: cgstPreview,
    sgstPreviewPaise: sgstPreview,
    igstPreviewPaise: igstPreview,
    taxPaise: Number(r.tax_paise),
    totalPaise: Number(r.total_paise),
    supplyType,
    hasStockShortage: totalShortage > 0,
    totalShortagePackets: totalShortage,
    notes: r.notes ? String(r.notes) : null,
    rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
    invoiceId: r.invoice_id ? Number(r.invoice_id) : null,
    invoiceNumber: r.invoice_number ? String(r.invoice_number) : null,
    items,
  };
}

export function listInvoices(db: DatabaseSync): InvoiceDto[] {
  const rows = db
    .prepare(
      `SELECT inv.*, so.order_number, c.name AS customer_name, c.gstin AS customer_gstin,
              c.state AS customer_state, c.billing_address AS customer_address
       FROM invoices inv
       JOIN sales_orders so ON so.id = inv.order_id
       JOIN customers c ON c.id = inv.customer_id
       ORDER BY inv.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => hydrateInvoice(db, r));
}

export function getInvoiceById(db: DatabaseSync, invoiceId: number): InvoiceDto | null {
  const row = db
    .prepare(
      `SELECT inv.*, so.order_number, c.name AS customer_name, c.gstin AS customer_gstin,
              c.state AS customer_state, c.billing_address AS customer_address
       FROM invoices inv
       JOIN sales_orders so ON so.id = inv.order_id
       JOIN customers c ON c.id = inv.customer_id
       WHERE inv.id = ?`
    )
    .get(invoiceId) as Record<string, unknown> | undefined;
  return row ? hydrateInvoice(db, row) : null;
}

function hydrateInvoice(db: DatabaseSync, r: Record<string, unknown>): InvoiceDto {
  const invId = Number(r.id);
  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id')
    .all(invId) as Array<{
    id: number;
    product_id: number;
    hsn_code: string;
    description: string;
    qty_packets: number;
    rate_paise: number;
    taxable_paise: number;
    gst_rate_bps: number;
    cgst_paise: number;
    sgst_paise: number;
    igst_paise: number;
    total_paise: number;
  }>;

  const payAgg = db
    .prepare('SELECT COALESCE(SUM(amount_paise), 0) AS paid FROM payments WHERE invoice_id = ?')
    .get(invId) as { paid: number };
  const cnAgg = db
    .prepare('SELECT COALESCE(SUM(amount_paise), 0) AS cn FROM credit_notes WHERE invoice_id = ?')
    .get(invId) as { cn: number };
  const dspAgg = db
    .prepare(
      `SELECT COALESCE(SUM(di.qty_packets), 0) AS qty
       FROM dispatch_items di
       JOIN dispatches d ON d.id = di.dispatch_id
       WHERE d.invoice_id = ?`
    )
    .get(invId) as { qty: number };

  const totalPaise = Number(r.total_paise);
  const paidPaise = payAgg.paid;
  const creditNotePaise = cnAgg.cn;
  const outstandingPaise = Math.max(0, totalPaise - paidPaise - creditNotePaise);
  const orderedQtyPackets = items.reduce((sum, i) => sum + i.qty_packets, 0);

  return {
    id: invId,
    invoiceNumber: String(r.invoice_number),
    financialYear: String(r.financial_year),
    orderId: Number(r.order_id),
    orderNumber: String(r.order_number),
    customerId: Number(r.customer_id),
    customerName: String(r.customer_name),
    customerGstin: String(r.customer_gstin),
    customerState: String(r.customer_state),
    customerAddress: String(r.customer_address),
    invoiceDate: String(r.invoice_date),
    dueDate: String(r.due_date),
    placeOfSupply: String(r.place_of_supply),
    supplyType: String(r.supply_type) as 'INTRA_STATE' | 'INTER_STATE',
    taxablePaise: Number(r.taxable_paise),
    cgstPaise: Number(r.cgst_paise),
    sgstPaise: Number(r.sgst_paise),
    igstPaise: Number(r.igst_paise),
    totalPaise,
    paidPaise,
    creditNotePaise,
    outstandingPaise,
    dispatchedQtyPackets: dspAgg.qty,
    orderedQtyPackets,
    status: String(r.status) as 'POSTED' | 'CANCELLED',
    items: items.map((i) => ({
      id: i.id,
      productId: i.product_id,
      hsnCode: i.hsn_code,
      description: i.description,
      qtyPackets: i.qty_packets,
      ratePaise: i.rate_paise,
      taxablePaise: i.taxable_paise,
      gstRateBps: i.gst_rate_bps,
      cgstPaise: i.cgst_paise,
      sgstPaise: i.sgst_paise,
      igstPaise: i.igst_paise,
      totalPaise: i.total_paise,
    })),
  };
}
