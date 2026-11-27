import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from '../db.ts';
import {
  fromMilliQty,
  paiseToMillipaise,
  toMilliQty,
  toPaise,
} from '../../src/shared/decimal.ts';
import type { AuthUser, MaterialDto } from '../../src/shared/types.ts';

export function writeAuditLog(
  db: DatabaseSync,
  user: AuthUser,
  action: string,
  entity: string,
  entityId: string | number,
  previousValue: unknown,
  newValue: unknown
): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, username, user_role, action, entity, entity_id, previous_value, new_value)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    user.id,
    user.username,
    user.role,
    action,
    entity,
    String(entityId),
    previousValue !== null && previousValue !== undefined ? JSON.stringify(previousValue) : null,
    newValue !== null && newValue !== undefined ? JSON.stringify(newValue) : null
  );
}

export function recordStockMovement(
  db: DatabaseSync,
  params: {
    itemType: 'MATERIAL' | 'PRODUCT';
    itemId: number;
    movementType:
      | 'OPENING_STOCK'
      | 'PURCHASE_RECEIPT'
      | 'PRODUCTION_ISSUE'
      | 'PRODUCTION_OUTPUT'
      | 'SALES_DISPATCH'
      | 'SALES_RETURN'
      | 'PURCHASE_RETURN'
      | 'STOCK_ADJUSTMENT'
      | 'DAMAGE'
      | 'SCRAP';
    qtyDeltaMilli: number;
    unit: string;
    unitCostMillipaise: number;
    referenceType: string;
    referenceId: number;
    referenceDoc: string;
    batchNo?: string | null;
    expiryDate?: string | null;
    reason?: string | null;
    userId: number;
  }
): void {
  const existing = db
    .prepare('SELECT qty_milli FROM stock_balances WHERE item_type = ? AND item_id = ?')
    .get(params.itemType, params.itemId) as { qty_milli: number } | undefined;

  const currentQtyMilli = existing?.qty_milli ?? 0;
  const nextQtyMilli = currentQtyMilli + params.qtyDeltaMilli;

  if (nextQtyMilli < 0) {
    throw new Error(
      `Insufficient stock for ${params.itemType} #${params.itemId}: available ${fromMilliQty(
        currentQtyMilli
      )} ${params.unit}, attempted change ${fromMilliQty(params.qtyDeltaMilli)} ${params.unit}`
    );
  }

  const totalCostMillipaise = Math.round(
    (Math.abs(params.qtyDeltaMilli) / 1000) * params.unitCostMillipaise
  );

  db.prepare(
    `INSERT INTO stock_ledger (
      item_type, item_id, movement_type, qty_delta_milli, unit,
      unit_cost_millipaise, total_cost_millipaise,
      reference_type, reference_id, reference_doc, batch_no, expiry_date, reason, user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.itemType,
    params.itemId,
    params.movementType,
    params.qtyDeltaMilli,
    params.unit,
    params.unitCostMillipaise,
    totalCostMillipaise,
    params.referenceType,
    params.referenceId,
    params.referenceDoc,
    params.batchNo ?? null,
    params.expiryDate ?? null,
    params.reason ?? null,
    params.userId
  );

  db.prepare(
    `INSERT INTO stock_balances (item_type, item_id, qty_milli, unit, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(item_type, item_id) DO UPDATE SET
       qty_milli = excluded.qty_milli,
       unit = excluded.unit,
       updated_at = datetime('now')`
  ).run(params.itemType, params.itemId, nextQtyMilli, params.unit);
}

/**
 * Computes Weighted Average Rate directly from immutable OPENING_STOCK + PURCHASE_RECEIPT entries
 * in stock_ledger:
 *   (Total Opening Value + Total Purchase Value) / (Total Opening Qty + Total Purchased Qty)
 */
export function recalculateWeightedAvgRate(db: DatabaseSync, materialId: number): number {
  const agg = db
    .prepare(
      `SELECT
         COALESCE(SUM(qty_delta_milli), 0) AS total_qty_milli,
         COALESCE(SUM(total_cost_millipaise), 0) AS total_cost_millipaise
       FROM stock_ledger
       WHERE item_type = 'MATERIAL'
         AND item_id = ?
         AND movement_type IN ('OPENING_STOCK', 'PURCHASE_RECEIPT')`
    )
    .get(materialId) as { total_qty_milli: number; total_cost_millipaise: number };

  if (agg.total_qty_milli <= 0) {
    return 0;
  }

  // total_cost_millipaise is in (qty_units * millipaise).
  // Wait: total_cost_millipaise = round((qty_milli / 1000) * rate_millipaise).
  // Therefore weightedAvgRateMillipaise = round((total_cost_millipaise * 1000) / total_qty_milli).
  const weightedAvgRateMillipaise = Math.round(
    (agg.total_cost_millipaise * 1000) / agg.total_qty_milli
  );

  db.prepare('UPDATE materials SET weighted_avg_rate_millipaise = ? WHERE id = ?').run(
    weightedAvgRateMillipaise,
    materialId
  );

  return weightedAvgRateMillipaise;
}

export function listMaterials(db: DatabaseSync): MaterialDto[] {
  const rows = db
    .prepare(
      `SELECT m.*, COALESCE(sb.qty_milli, 0) AS current_qty_milli
       FROM materials m
       LEFT JOIN stock_balances sb ON sb.item_type = 'MATERIAL' AND sb.item_id = m.id
       ORDER BY m.category, m.id`
    )
    .all() as Array<{
    id: number;
    code: string;
    name: string;
    category: 'RAW_MATERIAL' | 'PACKAGING';
    unit: string;
    standard_rate_paise: number;
    weighted_avg_rate_millipaise: number;
    reorder_level_milli: number;
    current_qty_milli: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    category: r.category,
    unit: r.unit,
    standardRatePaise: r.standard_rate_paise,
    weightedAvgRateMillipaise: r.weighted_avg_rate_millipaise,
    reorderLevelMilli: r.reorder_level_milli,
    currentQtyMilli: r.current_qty_milli,
    isLowStock: r.current_qty_milli <= r.reorder_level_milli,
  }));
}

export interface PurchaseItemInput {
  materialId: number;
  qty: number;
  rateRupees: number;
  batchNo?: string;
  expiryDate?: string;
}

export function createPurchaseReceipt(
  db: DatabaseSync,
  input: {
    supplierId: number;
    supplierInvoiceNo: string;
    purchaseDate: string;
    notes?: string;
    items: PurchaseItemInput[];
  },
  user: AuthUser
) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one material item is required for a purchase receipt.');
  }

  return runInTransaction(db, () => {
    const supplier = db
      .prepare('SELECT id, name FROM suppliers WHERE id = ?')
      .get(input.supplierId) as { id: number; name: string } | undefined;
    if (!supplier) {
      throw new Error('Selected supplier does not exist.');
    }

    const seqRow = db.prepare('SELECT COUNT(*) as cnt FROM purchases').get() as { cnt: number };
    const grnNumber = `GRN-2627-${String(seqRow.cnt + 1).padStart(4, '0')}`;

    let totalAmountPaise = 0;
    const resolvedItems = input.items.map((item) => {
      if (item.qty <= 0 || item.rateRupees <= 0) {
        throw new Error('Quantity and purchase rate must be greater than zero.');
      }
      const mat = db
        .prepare('SELECT id, name, unit FROM materials WHERE id = ?')
        .get(item.materialId) as { id: number; name: string; unit: string } | undefined;
      if (!mat) {
        throw new Error(`Material #${item.materialId} not found.`);
      }
      const qtyMilli = toMilliQty(item.qty);
      const ratePaise = toPaise(item.rateRupees);
      const amountPaise = Math.round((qtyMilli / 1000) * ratePaise);
      totalAmountPaise += amountPaise;
      return {
        ...item,
        mat,
        qtyMilli,
        ratePaise,
        amountPaise,
      };
    });

    const purchaseRes = db
      .prepare(
        `INSERT INTO purchases (grn_number, supplier_id, supplier_invoice_no, purchase_date, total_amount_paise, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        grnNumber,
        input.supplierId,
        input.supplierInvoiceNo,
        input.purchaseDate,
        totalAmountPaise,
        input.notes ?? null,
        user.id
      );
    const purchaseId = Number(purchaseRes.lastInsertRowid);

    const insertItem = db.prepare(
      `INSERT INTO purchase_items (purchase_id, material_id, qty_milli, unit, rate_paise, amount_paise, batch_no, expiry_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of resolvedItems) {
      insertItem.run(
        purchaseId,
        item.materialId,
        item.qtyMilli,
        item.mat.unit,
        item.ratePaise,
        item.amountPaise,
        item.batchNo ?? null,
        item.expiryDate ?? null
      );

      recordStockMovement(db, {
        itemType: 'MATERIAL',
        itemId: item.materialId,
        movementType: 'PURCHASE_RECEIPT',
        qtyDeltaMilli: item.qtyMilli,
        unit: item.mat.unit,
        unitCostMillipaise: paiseToMillipaise(item.ratePaise),
        referenceType: 'PURCHASE',
        referenceId: purchaseId,
        referenceDoc: grnNumber,
        batchNo: item.batchNo ?? null,
        expiryDate: item.expiryDate ?? null,
        reason: `Purchased from ${supplier.name} (Inv: ${input.supplierInvoiceNo})`,
        userId: user.id,
      });

      recalculateWeightedAvgRate(db, item.materialId);
    }

    writeAuditLog(db, user, 'CREATE_PURCHASE', 'PURCHASE', purchaseId, null, {
      grnNumber,
      supplierId: input.supplierId,
      totalAmountPaise,
      items: resolvedItems.map((i) => ({
        material: i.mat.name,
        qty: i.qty,
        rateRupees: i.rateRupees,
      })),
    });

    return {
      id: purchaseId,
      grnNumber,
      totalAmountPaise,
    };
  });
}

export function adjustStock(
  db: DatabaseSync,
  input: {
    itemType: 'MATERIAL' | 'PRODUCT';
    itemId: number;
    movementType: 'STOCK_ADJUSTMENT' | 'DAMAGE' | 'SCRAP';
    qtyDelta: number;
    reason: string;
  },
  user: AuthUser
) {
  if (!input.reason || input.reason.trim().length < 3) {
    throw new Error('Audit reason is mandatory for stock adjustments.');
  }
  if (input.qtyDelta === 0) {
    throw new Error('Adjustment quantity cannot be zero.');
  }

  return runInTransaction(db, () => {
    let unit = 'packet';
    let rateMillipaise = 0;

    if (input.itemType === 'MATERIAL') {
      const mat = db
        .prepare('SELECT unit, weighted_avg_rate_millipaise FROM materials WHERE id = ?')
        .get(input.itemId) as { unit: string; weighted_avg_rate_millipaise: number } | undefined;
      if (!mat) throw new Error('Material not found.');
      unit = mat.unit;
      rateMillipaise = mat.weighted_avg_rate_millipaise;
    } else {
      const prod = db
        .prepare('SELECT unit, selling_price_paise FROM products WHERE id = ?')
        .get(input.itemId) as { unit: string; selling_price_paise: number } | undefined;
      if (!prod) throw new Error('Product not found.');
      unit = prod.unit;
      rateMillipaise = paiseToMillipaise(prod.selling_price_paise);
    }

    const qtyDeltaMilli = toMilliQty(input.qtyDelta);
    const seq = db.prepare('SELECT COUNT(*) as cnt FROM stock_ledger').get() as { cnt: number };
    const docRef = `ADJ-${String(seq.cnt + 1).padStart(5, '0')}`;

    recordStockMovement(db, {
      itemType: input.itemType,
      itemId: input.itemId,
      movementType: input.movementType,
      qtyDeltaMilli,
      unit,
      unitCostMillipaise: rateMillipaise,
      referenceType: 'ADJUSTMENT',
      referenceId: seq.cnt + 1,
      referenceDoc: docRef,
      reason: input.reason.trim(),
      userId: user.id,
    });

    writeAuditLog(db, user, 'STOCK_ADJUSTMENT', input.itemType, input.itemId, null, {
      movementType: input.movementType,
      qtyDelta: input.qtyDelta,
      reason: input.reason,
      docRef,
    });

    return { referenceDoc: docRef };
  });
}

export function reconcileStock(db: DatabaseSync) {
  const rows = db
    .prepare(
      `SELECT
         sb.item_type,
         sb.item_id,
         sb.qty_milli AS balance_qty_milli,
         sb.unit,
         COALESCE(SUM(sl.qty_delta_milli), 0) AS ledger_sum_milli
       FROM stock_balances sb
       LEFT JOIN stock_ledger sl ON sl.item_type = sb.item_type AND sl.item_id = sb.item_id
       GROUP BY sb.item_type, sb.item_id, sb.qty_milli, sb.unit`
    )
    .all() as Array<{
    item_type: 'MATERIAL' | 'PRODUCT';
    item_id: number;
    balance_qty_milli: number;
    unit: string;
    ledger_sum_milli: number;
  }>;

  return rows.map((r) => ({
    itemType: r.item_type,
    itemId: r.item_id,
    unit: r.unit,
    balanceQtyMilli: r.balance_qty_milli,
    ledgerSumMilli: r.ledger_sum_milli,
    isReconciled: r.balance_qty_milli === r.ledger_sum_milli,
  }));
}
