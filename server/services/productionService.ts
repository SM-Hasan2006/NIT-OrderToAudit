import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from '../db.ts';
import {
  calcLineCostPaise,
  calcVarianceBps,
  classifyVariance,
  toMilliQty,
  toPaise,
} from '../../src/shared/decimal.ts';
import type { AuthUser, ProductBomConfigDto, ProductionRunDto } from '../../src/shared/types.ts';
import { recordStockMovement, writeAuditLog } from './inventoryService.ts';

export function listProductBoms(db: DatabaseSync): ProductBomConfigDto[] {
  const mappings = db
    .prepare(
      `SELECT
         pb.id AS mapping_id,
         pb.product_id,
         p.name AS product_name,
         p.sku,
         p.pack_size_grams,
         pb.bom_id,
         bh.code AS bom_code,
         bh.name AS bom_name,
         bh.version,
         bh.is_active,
         bh.effective_date,
         pb.expected_output_packets,
         pb.pouch_material_id,
         mp.name AS pouch_material_name,
         pb.pouch_qty_per_batch_milli,
         pb.carton_material_id,
         mc.name AS carton_material_name,
         pb.carton_qty_per_batch_milli
       FROM product_boms pb
       JOIN products p ON p.id = pb.product_id
       JOIN bom_headers bh ON bh.id = pb.bom_id
       JOIN materials mp ON mp.id = pb.pouch_material_id
       JOIN materials mc ON mc.id = pb.carton_material_id
       ORDER BY p.id`
    )
    .all() as Array<{
    mapping_id: number;
    product_id: number;
    product_name: string;
    sku: string;
    pack_size_grams: number;
    bom_id: number;
    bom_code: string;
    bom_name: string;
    version: string;
    is_active: number;
    effective_date: string;
    expected_output_packets: number;
    pouch_material_id: number;
    pouch_material_name: string;
    pouch_qty_per_batch_milli: number;
    carton_material_id: number;
    carton_material_name: string;
    carton_qty_per_batch_milli: number;
  }>;

  const getIng = db.prepare(
    `SELECT bi.id, bi.material_id, m.name AS material_name, m.code AS material_code,
            bi.qty_per_batch_milli, bi.unit, m.weighted_avg_rate_millipaise
     FROM bom_ingredients bi
     JOIN materials m ON m.id = bi.material_id
     WHERE bi.bom_id = ?
     ORDER BY bi.id`
  );

  return mappings.map((m) => {
    const ingredients = getIng.all(m.bom_id) as Array<{
      id: number;
      material_id: number;
      material_name: string;
      material_code: string;
      qty_per_batch_milli: number;
      unit: string;
      weighted_avg_rate_millipaise: number;
    }>;

    return {
      mappingId: m.mapping_id,
      productId: m.product_id,
      productName: m.product_name,
      sku: m.sku,
      packSizeGrams: m.pack_size_grams,
      bomId: m.bom_id,
      bomCode: m.bom_code,
      bomName: m.bom_name,
      version: m.version,
      expectedOutputPackets: m.expected_output_packets,
      pouchMaterialId: m.pouch_material_id,
      pouchMaterialName: m.pouch_material_name,
      pouchQtyPerBatchMilli: m.pouch_qty_per_batch_milli,
      cartonMaterialId: m.carton_material_id,
      cartonMaterialName: m.carton_material_name,
      cartonQtyPerBatchMilli: m.carton_qty_per_batch_milli,
      isActive: m.is_active === 1,
      effectiveDate: m.effective_date,
      ingredients: ingredients.map((ing) => ({
        id: ing.id,
        materialId: ing.material_id,
        materialName: ing.material_name,
        materialCode: ing.material_code,
        qtyPerBatchMilli: ing.qty_per_batch_milli,
        unit: ing.unit,
        weightedAvgRateMillipaise: ing.weighted_avg_rate_millipaise,
      })),
    };
  });
}

export interface CreateProductionRunInput {
  productId: number;
  batchSize: number;
  actualIngredients: Array<{
    materialId: number;
    actualQty: number;
  }>;
  actualGoodPackets: number;
  damagedPouches: number;
  cartonsUsed: number;
  scrapKg?: number;
  labourCostRupees: number;
  overheadCostRupees: number;
  runDate: string;
  notes?: string;
  idempotencyKey?: string;
}

export function createProductionRun(
  db: DatabaseSync,
  input: CreateProductionRunInput,
  user: AuthUser
): ProductionRunDto {
  if (input.batchSize <= 0) {
    throw new Error('Batch size must be greater than zero.');
  }
  if (input.actualGoodPackets <= 0) {
    throw new Error('Actual good packets produced must be greater than zero.');
  }
  if (input.damagedPouches < 0 || input.cartonsUsed < 0) {
    throw new Error('Damaged pouches and cartons used cannot be negative.');
  }

  return runInTransaction(db, () => {
    if (input.idempotencyKey) {
      const dup = db
        .prepare('SELECT id FROM production_runs WHERE idempotency_key = ?')
        .get(input.idempotencyKey) as { id: number } | undefined;
      if (dup) {
        return getProductionRunById(db, dup.id)!;
      }
    }

    const bomConfig = listProductBoms(db).find((b) => b.productId === input.productId && b.isActive);
    if (!bomConfig) {
      throw new Error('No active BOM configuration found for the selected product.');
    }

    const tolRow = db
      .prepare("SELECT value FROM system_settings WHERE key = 'variance_tolerance_bps'")
      .get() as { value: string } | undefined;
    const toleranceBps = tolRow ? Number(tolRow.value) : 300;

    const batchSizeMilli = toMilliQty(input.batchSize);
    const expectedOutputPackets = Math.round(bomConfig.expectedOutputPackets * input.batchSize);

    const seqRow = db.prepare('SELECT COUNT(*) as cnt FROM production_runs').get() as { cnt: number };
    const runNumber = `PRD-2627-${String(seqRow.cnt + 1).padStart(4, '0')}`;

    const labourCostPaise = toPaise(input.labourCostRupees);
    const overheadCostPaise = toPaise(input.overheadCostRupees);

    // Insert run header first to get runId for ledger references
    const runInsert = db
      .prepare(
        `INSERT INTO production_runs (
          run_number, product_id, bom_id, batch_size_milli, expected_output_packets,
          actual_good_packets, damaged_pouches, cartons_used, scrap_kg_milli,
          labour_cost_paise, overhead_cost_paise, variance_tolerance_bps,
          run_date, notes, idempotency_key, supervisor_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        runNumber,
        input.productId,
        bomConfig.bomId,
        batchSizeMilli,
        expectedOutputPackets,
        input.actualGoodPackets,
        input.damagedPouches,
        input.cartonsUsed,
        toMilliQty(input.scrapKg ?? 0),
        labourCostPaise,
        overheadCostPaise,
        toleranceBps,
        input.runDate,
        input.notes ?? null,
        input.idempotencyKey ?? null,
        user.id
      );

    const runId = Number(runInsert.lastInsertRowid);

    const insertIssue = db.prepare(
      `INSERT INTO production_material_issues (
        run_id, material_id, item_role, planned_qty_milli, actual_qty_milli, damaged_qty_milli,
        unit, rate_millipaise, cost_paise, variance_bps, variance_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let materialCostPaise = 0;

    // 1. Issue Raw Ingredients
    for (const ing of bomConfig.ingredients) {
      const plannedQtyMilli = Math.round((ing.qtyPerBatchMilli * batchSizeMilli) / 1000);
      const override = input.actualIngredients.find((a) => a.materialId === ing.materialId);
      const actualQtyMilli = override ? toMilliQty(override.actualQty) : plannedQtyMilli;

      if (actualQtyMilli < 0) {
        throw new Error(`Actual quantity for ${ing.materialName} cannot be negative.`);
      }

      const rateMillipaise = ing.weightedAvgRateMillipaise;
      const costPaise = calcLineCostPaise(actualQtyMilli, rateMillipaise);
      materialCostPaise += costPaise;

      const varianceBps = calcVarianceBps(actualQtyMilli, plannedQtyMilli);
      const varianceStatus = classifyVariance(varianceBps, toleranceBps, 'CONSUMPTION');

      insertIssue.run(
        runId,
        ing.materialId,
        'INGREDIENT',
        plannedQtyMilli,
        actualQtyMilli,
        0,
        ing.unit,
        rateMillipaise,
        costPaise,
        varianceBps,
        varianceStatus
      );

      recordStockMovement(db, {
        itemType: 'MATERIAL',
        itemId: ing.materialId,
        movementType: 'PRODUCTION_ISSUE',
        qtyDeltaMilli: -actualQtyMilli,
        unit: ing.unit,
        unitCostMillipaise: rateMillipaise,
        referenceType: 'PRODUCTION_RUN',
        referenceId: runId,
        referenceDoc: runNumber,
        reason: `Issued to ${runNumber} (${bomConfig.productName})`,
        userId: user.id,
      });
    }

    // 2. Issue Packaging: Pouches (actual good packets + damaged pouches)
    let packagingCostPaise = 0;
    const pouchMat = db
      .prepare('SELECT id, name, unit, weighted_avg_rate_millipaise FROM materials WHERE id = ?')
      .get(bomConfig.pouchMaterialId) as {
      id: number;
      name: string;
      unit: string;
      weighted_avg_rate_millipaise: number;
    };

    const plannedPouchMilli = Math.round((bomConfig.pouchQtyPerBatchMilli * batchSizeMilli) / 1000);
    const goodPouchMilli = toMilliQty(input.actualGoodPackets);
    const damagedPouchMilli = toMilliQty(input.damagedPouches);
    const totalPouchConsumedMilli = goodPouchMilli + damagedPouchMilli;
    const pouchCostPaise = calcLineCostPaise(totalPouchConsumedMilli, pouchMat.weighted_avg_rate_millipaise);
    packagingCostPaise += pouchCostPaise;

    const pouchVarBps = calcVarianceBps(totalPouchConsumedMilli, plannedPouchMilli);
    const pouchVarStatus = classifyVariance(pouchVarBps, toleranceBps, 'CONSUMPTION');

    insertIssue.run(
      runId,
      pouchMat.id,
      'PACKAGING',
      plannedPouchMilli,
      totalPouchConsumedMilli,
      damagedPouchMilli,
      pouchMat.unit,
      pouchMat.weighted_avg_rate_millipaise,
      pouchCostPaise,
      pouchVarBps,
      pouchVarStatus
    );

    if (goodPouchMilli > 0) {
      recordStockMovement(db, {
        itemType: 'MATERIAL',
        itemId: pouchMat.id,
        movementType: 'PRODUCTION_ISSUE',
        qtyDeltaMilli: -goodPouchMilli,
        unit: pouchMat.unit,
        unitCostMillipaise: pouchMat.weighted_avg_rate_millipaise,
        referenceType: 'PRODUCTION_RUN',
        referenceId: runId,
        referenceDoc: runNumber,
        reason: `${input.actualGoodPackets} pouches packed in ${runNumber}`,
        userId: user.id,
      });
    }
    if (damagedPouchMilli > 0) {
      recordStockMovement(db, {
        itemType: 'MATERIAL',
        itemId: pouchMat.id,
        movementType: 'DAMAGE',
        qtyDeltaMilli: -damagedPouchMilli,
        unit: pouchMat.unit,
        unitCostMillipaise: pouchMat.weighted_avg_rate_millipaise,
        referenceType: 'PRODUCTION_RUN',
        referenceId: runId,
        referenceDoc: runNumber,
        reason: `${input.damagedPouches} pouches damaged during sealing in ${runNumber}`,
        userId: user.id,
      });
    }

    // 3. Issue Packaging: Cartons
    const cartonMat = db
      .prepare('SELECT id, name, unit, weighted_avg_rate_millipaise FROM materials WHERE id = ?')
      .get(bomConfig.cartonMaterialId) as {
      id: number;
      name: string;
      unit: string;
      weighted_avg_rate_millipaise: number;
    };
    const plannedCartonMilli = Math.round((bomConfig.cartonQtyPerBatchMilli * batchSizeMilli) / 1000);
    const actualCartonMilli = toMilliQty(input.cartonsUsed);
    const cartonCostPaise = calcLineCostPaise(actualCartonMilli, cartonMat.weighted_avg_rate_millipaise);
    packagingCostPaise += cartonCostPaise;

    const cartonVarBps = calcVarianceBps(actualCartonMilli, plannedCartonMilli);
    const cartonVarStatus = classifyVariance(cartonVarBps, toleranceBps, 'CONSUMPTION');

    insertIssue.run(
      runId,
      cartonMat.id,
      'PACKAGING',
      plannedCartonMilli,
      actualCartonMilli,
      0,
      cartonMat.unit,
      cartonMat.weighted_avg_rate_millipaise,
      cartonCostPaise,
      cartonVarBps,
      cartonVarStatus
    );

    if (actualCartonMilli > 0) {
      recordStockMovement(db, {
        itemType: 'MATERIAL',
        itemId: cartonMat.id,
        movementType: 'PRODUCTION_ISSUE',
        qtyDeltaMilli: -actualCartonMilli,
        unit: cartonMat.unit,
        unitCostMillipaise: cartonMat.weighted_avg_rate_millipaise,
        referenceType: 'PRODUCTION_RUN',
        referenceId: runId,
        referenceDoc: runNumber,
        reason: `${input.cartonsUsed} cartons consumed in ${runNumber}`,
        userId: user.id,
      });
    }

    // 4. Compute Total Run Cost, Cost per Good Packet & Yield Variance
    const totalCostPaise = materialCostPaise + packagingCostPaise + labourCostPaise + overheadCostPaise;
    // totalCostPaise * 10 = millipaise; divide by actualGoodPackets
    const costPerPacketMillipaise = Math.round((totalCostPaise * 10) / input.actualGoodPackets);
    const yieldVarianceBps = calcVarianceBps(
      toMilliQty(input.actualGoodPackets),
      toMilliQty(expectedOutputPackets)
    );

    db.prepare(
      `UPDATE production_runs
       SET material_cost_paise = ?,
           packaging_cost_paise = ?,
           total_cost_paise = ?,
           cost_per_packet_millipaise = ?,
           yield_variance_bps = ?
       WHERE id = ?`
    ).run(
      materialCostPaise,
      packagingCostPaise,
      totalCostPaise,
      costPerPacketMillipaise,
      yieldVarianceBps,
      runId
    );

    // 5. Credit Finished Goods Stock
    recordStockMovement(db, {
      itemType: 'PRODUCT',
      itemId: input.productId,
      movementType: 'PRODUCTION_OUTPUT',
      qtyDeltaMilli: toMilliQty(input.actualGoodPackets),
      unit: 'packet',
      unitCostMillipaise: costPerPacketMillipaise,
      referenceType: 'PRODUCTION_RUN',
      referenceId: runId,
      referenceDoc: runNumber,
      batchNo: runNumber,
      reason: `Produced ${input.actualGoodPackets} good packets of ${bomConfig.productName}`,
      userId: user.id,
    });

    writeAuditLog(db, user, 'CONFIRM_PRODUCTION_RUN', 'PRODUCTION_RUN', runId, null, {
      runNumber,
      product: bomConfig.productName,
      expectedOutputPackets,
      actualGoodPackets: input.actualGoodPackets,
      yieldVarianceBps,
      totalCostPaise,
      costPerPacketMillipaise,
    });

    return getProductionRunById(db, runId)!;
  });
}

export function listProductionRuns(db: DatabaseSync): ProductionRunDto[] {
  const rows = db
    .prepare(
      `SELECT pr.*, p.name AS product_name, p.sku, p.selling_price_paise, bh.name AS bom_name, u.full_name AS supervisor_name
       FROM production_runs pr
       JOIN products p ON p.id = pr.product_id
       JOIN bom_headers bh ON bh.id = pr.bom_id
       JOIN users u ON u.id = pr.supervisor_id
       ORDER BY pr.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => hydrateProductionRun(db, r));
}

export function getProductionRunById(db: DatabaseSync, id: number): ProductionRunDto | null {
  const row = db
    .prepare(
      `SELECT pr.*, p.name AS product_name, p.sku, p.selling_price_paise, bh.name AS bom_name, u.full_name AS supervisor_name
       FROM production_runs pr
       JOIN products p ON p.id = pr.product_id
       JOIN bom_headers bh ON bh.id = pr.bom_id
       JOIN users u ON u.id = pr.supervisor_id
       WHERE pr.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? hydrateProductionRun(db, row) : null;
}

function hydrateProductionRun(db: DatabaseSync, r: Record<string, unknown>): ProductionRunDto {
  const issues = db
    .prepare(
      `SELECT pmi.*, m.name AS material_name
       FROM production_material_issues pmi
       JOIN materials m ON m.id = pmi.material_id
       WHERE pmi.run_id = ?
       ORDER BY pmi.id`
    )
    .all(Number(r.id)) as Array<{
    id: number;
    material_id: number;
    material_name: string;
    item_role: 'INGREDIENT' | 'PACKAGING';
    planned_qty_milli: number;
    actual_qty_milli: number;
    damaged_qty_milli: number;
    unit: string;
    rate_millipaise: number;
    cost_paise: number;
    variance_bps: number;
    variance_status: 'NORMAL' | 'WARNING' | 'CRITICAL';
  }>;

  const sellingPricePaise = Number(r.selling_price_paise);
  const costPerPacketMillipaise = Number(r.cost_per_packet_millipaise);
  const costPerPacketPaise = Math.round(costPerPacketMillipaise / 10);
  const grossMarginPaise = sellingPricePaise - costPerPacketPaise;
  const grossMarginBps =
    sellingPricePaise > 0 ? Math.round((grossMarginPaise * 10000) / sellingPricePaise) : 0;
  const yieldVarBps = Number(r.yield_variance_bps);
  const toleranceBps = Number(r.variance_tolerance_bps);

  return {
    id: Number(r.id),
    runNumber: String(r.run_number),
    productId: Number(r.product_id),
    productName: String(r.product_name),
    sku: String(r.sku),
    bomId: Number(r.bom_id),
    bomName: String(r.bom_name),
    batchSizeMilli: Number(r.batch_size_milli),
    expectedOutputPackets: Number(r.expected_output_packets),
    actualGoodPackets: Number(r.actual_good_packets),
    damagedPouches: Number(r.damaged_pouches),
    cartonsUsed: Number(r.cartons_used),
    scrapKgMilli: Number(r.scrap_kg_milli),
    labourCostPaise: Number(r.labour_cost_paise),
    overheadCostPaise: Number(r.overhead_cost_paise),
    materialCostPaise: Number(r.material_cost_paise),
    packagingCostPaise: Number(r.packaging_cost_paise),
    totalCostPaise: Number(r.total_cost_paise),
    costPerPacketMillipaise,
    yieldVarianceBps: yieldVarBps,
    yieldVarianceStatus: classifyVariance(yieldVarBps, toleranceBps, 'YIELD'),
    runDate: String(r.run_date),
    notes: r.notes ? String(r.notes) : null,
    supervisorName: String(r.supervisor_name),
    sellingPricePaise,
    grossMarginPaise,
    grossMarginBps,
    issues: issues.map((i) => ({
      id: i.id,
      materialId: i.material_id,
      materialName: i.material_name,
      itemRole: i.item_role,
      plannedQtyMilli: i.planned_qty_milli,
      actualQtyMilli: i.actual_qty_milli,
      damagedQtyMilli: i.damaged_qty_milli,
      unit: i.unit,
      rateMillipaise: i.rate_millipaise,
      costPaise: i.cost_paise,
      varianceBps: i.variance_bps,
      varianceStatus: i.variance_status,
    })),
  };
}
