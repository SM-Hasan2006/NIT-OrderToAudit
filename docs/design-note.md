# NEXORA Design Note — Order-to-Audit Manufacturing ERP

## 1. Data Model & Integrity Architecture

NEXORA uses a normalized relational schema (`database/migrations/001_init.sql`) with strict foreign keys, `CHECK` constraints, and `BEGIN IMMEDIATE` ACID transactions:

- **Master Entities**: `users`, `customers`, `suppliers`, `materials` (`RAW_MATERIAL` | `PACKAGING`), `products` (includes per-SKU `packets_per_carton`, `hsn_code`, `gst_rate_bps`), `bom_headers`, `bom_ingredients`, `product_boms`.
- **Sales Loop**: `sales_orders` → `sales_order_items` → `invoices` (sequential per FY via `invoice_sequences`) → `invoice_items` → `dispatches` → `payments` / `credit_notes`.
- **Production Loop**: `purchases` → `purchase_items` → `production_runs` → `production_material_issues`.
- **Immutable Traceability**: Every stock change appends a row to `stock_ledger` referencing its source document (`OPENING`, `PURCHASE`, `PRODUCTION_RUN`, `DISPATCH`, `CREDIT_NOTE`, `ADJUSTMENT`) and atomically updates `stock_balances`. Posted invoices and confirmed production runs are never deleted; corrections use Credit Notes or documented reversal adjustments logged in `audit_logs`.

### Fixed-Point Arithmetic
- **Ledger money**: Integer **paise** (`1 INR = 100 paise`).
- **Unit rates & packet costs**: Integer **millipaise** (`1 INR = 1000 millipaise`, preserving `₹43.125/kg` exactly).
- **Quantities**: Integer **milli-units** (`1 unit = 1000 milli-units`, e.g., `10.5 L = 10500`).
- **Percentages**: **Basis points** (`1% = 100 bps`, e.g., `2.5% = 250 bps`, `3% tolerance = 300 bps`).

## 2. Stock Calculation & Reconciliation

All balances satisfy the invariant:
$$\text{Closing Balance} = \text{Opening Balance} + \text{Receipts/Output} - \text{Issues/Dispatches/Damage} \pm \text{Adjustments}$$

The `/api/inventory/reconcile` endpoint verifies every `stock_balances` projection against `SUM(qty_delta_milli)` in `stock_ledger`. Concurrent dispatches are serialized via SQLite `BEGIN IMMEDIATE` locks, guaranteeing two admins cannot dispatch the same 88 packets simultaneously.

## 3. BOM Consumption & Multi-Pack Sharing

Recipes are decoupled from pack-size packaging:
- `bom_headers` + `bom_ingredients` define the shared base batch (e.g., `BOM-MRK-V1`: 40 kg Flour, 10 L Oil, 1.2 kg Spice Mix).
- `product_boms` links each finished SKU (`Murukku 200 g` expecting 200 packets; `Murukku 500 g` expecting 80 packets) to the shared recipe plus its specific pouch and carton materials.
- During a production run, planned ingredient consumption scales linearly by `batchSize`, actual consumption deducts raw materials (`PRODUCTION_ISSUE`), good + damaged pouches deduct packaging (`PRODUCTION_ISSUE` + `DAMAGE`), and `actualGoodPackets` credit finished goods (`PRODUCTION_OUTPUT`).

## 4. Variance & Tolerance Logic

- **Consumption Variance**: $\frac{\text{Actual} - \text{Planned}}{\text{Planned}} \times 100$ (e.g. `10.5 L` vs `10 L` = `+5.0%` → flagged `WARNING` above `3%` tolerance).
- **Yield Variance**: $\frac{\text{Actual Good} - \text{Expected}}{\text{Expected}} \times 100$ (e.g. `188` vs `200` = `-6.0%` → flagged `CRITICAL` beyond `2×` tolerance).

## 5. Costing Method & Overheads

1. **Raw Material Valuation — Weighted Average Cost**: Recomputed directly from `OPENING_STOCK` + `PURCHASE_RECEIPT` ledger entries (`(100×42 + 60×45)/160 = ₹43.125/kg`). Chosen over FIFO because bulk flour/oil in a small food factory are physically commingled in silos/tanks.
2. **Overhead Allocation**: Direct run-level assignment of labour (`₹1,200`) and gas/power (`₹600`) divided across **actual good packets produced** (`188`), ensuring wastage is absorbed into unit cost (`₹5,855 / 188 = ₹31.14/packet`).

## 6. Place-of-Supply GST Rule

Factory is registered in **Tamil Nadu** (`33AAACN4821K1Z5`). If `customer.state == factory_state`, 5% GST splits equally into **2.5% CGST + 2.5% SGST**; otherwise **5% IGST** applies.
