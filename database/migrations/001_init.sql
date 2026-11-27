-- NEXORA Order-to-Audit Manufacturing ERP Schema (SQLite / ANSI-SQL compatible)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SALESMAN', 'ADMIN', 'PRODUCTION', 'ACCOUNTANT', 'OWNER')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  customer_type TEXT NOT NULL CHECK (customer_type IN ('RETAILER', 'DISTRIBUTOR')),
  gstin TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  billing_address TEXT NOT NULL,
  shipping_address TEXT NOT NULL,
  phone TEXT NOT NULL,
  credit_limit_paise INTEGER NOT NULL DEFAULT 0,
  payment_terms TEXT NOT NULL DEFAULT 'Net 15',
  assigned_salesman_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  gstin TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  address TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('RAW_MATERIAL', 'PACKAGING')),
  unit TEXT NOT NULL CHECK (unit IN ('kg', 'g', 'litre', 'ml', 'piece')),
  standard_rate_paise INTEGER NOT NULL,
  weighted_avg_rate_millipaise INTEGER NOT NULL,
  reorder_level_milli INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  pack_size_grams INTEGER NOT NULL,
  unit TEXT NOT NULL DEFAULT 'packet',
  packets_per_carton INTEGER NOT NULL DEFAULT 20,
  selling_price_paise INTEGER NOT NULL,
  gst_rate_bps INTEGER NOT NULL DEFAULT 500,
  hsn_code TEXT NOT NULL DEFAULT '21069099',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_price_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  custom_price_paise INTEGER NOT NULL,
  effective_from TEXT NOT NULL DEFAULT (date('now')),
  UNIQUE (customer_id, product_id)
);

CREATE TABLE IF NOT EXISTS bom_headers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0',
  effective_date TEXT NOT NULL DEFAULT (date('now')),
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bom_ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bom_id INTEGER NOT NULL REFERENCES bom_headers(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES materials(id),
  qty_per_batch_milli INTEGER NOT NULL,
  unit TEXT NOT NULL,
  UNIQUE (bom_id, material_id)
);

CREATE TABLE IF NOT EXISTS product_boms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL UNIQUE REFERENCES products(id),
  bom_id INTEGER NOT NULL REFERENCES bom_headers(id),
  expected_output_packets INTEGER NOT NULL,
  pouch_material_id INTEGER NOT NULL REFERENCES materials(id),
  pouch_qty_per_batch_milli INTEGER NOT NULL,
  carton_material_id INTEGER NOT NULL REFERENCES materials(id),
  carton_qty_per_batch_milli INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grn_number TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  supplier_invoice_no TEXT NOT NULL,
  purchase_date TEXT NOT NULL,
  total_amount_paise INTEGER NOT NULL,
  notes TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES materials(id),
  qty_milli INTEGER NOT NULL,
  unit TEXT NOT NULL,
  rate_paise INTEGER NOT NULL,
  amount_paise INTEGER NOT NULL,
  batch_no TEXT,
  expiry_date TEXT
);

CREATE TABLE IF NOT EXISTS production_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_number TEXT NOT NULL UNIQUE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  bom_id INTEGER NOT NULL REFERENCES bom_headers(id),
  batch_size_milli INTEGER NOT NULL,
  expected_output_packets INTEGER NOT NULL,
  actual_good_packets INTEGER NOT NULL,
  damaged_pouches INTEGER NOT NULL DEFAULT 0,
  cartons_used INTEGER NOT NULL DEFAULT 0,
  scrap_kg_milli INTEGER NOT NULL DEFAULT 0,
  labour_cost_paise INTEGER NOT NULL DEFAULT 0,
  overhead_cost_paise INTEGER NOT NULL DEFAULT 0,
  material_cost_paise INTEGER NOT NULL DEFAULT 0,
  packaging_cost_paise INTEGER NOT NULL DEFAULT 0,
  total_cost_paise INTEGER NOT NULL DEFAULT 0,
  cost_per_packet_millipaise INTEGER NOT NULL DEFAULT 0,
  yield_variance_bps INTEGER NOT NULL DEFAULT 0,
  variance_tolerance_bps INTEGER NOT NULL DEFAULT 300,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'REVERSED')),
  run_date TEXT NOT NULL,
  notes TEXT,
  idempotency_key TEXT UNIQUE,
  supervisor_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS production_material_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES production_runs(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES materials(id),
  item_role TEXT NOT NULL CHECK (item_role IN ('INGREDIENT', 'PACKAGING')),
  planned_qty_milli INTEGER NOT NULL,
  actual_qty_milli INTEGER NOT NULL,
  damaged_qty_milli INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL,
  rate_millipaise INTEGER NOT NULL,
  cost_paise INTEGER NOT NULL,
  variance_bps INTEGER NOT NULL,
  variance_status TEXT NOT NULL CHECK (variance_status IN ('NORMAL', 'WARNING', 'CRITICAL'))
);

CREATE TABLE IF NOT EXISTS sales_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  salesman_id INTEGER NOT NULL REFERENCES users(id),
  order_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUBMITTED', 'APPROVED', 'REJECTED', 'INVOICED', 'PARTIALLY_DISPATCHED', 'DISPATCHED')),
  subtotal_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  notes TEXT,
  client_offline_id TEXT UNIQUE,
  approved_by INTEGER REFERENCES users(id),
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales_order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty_packets INTEGER NOT NULL,
  unit_price_paise INTEGER NOT NULL,
  gst_rate_bps INTEGER NOT NULL,
  line_total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invoice_sequences (
  financial_year TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  financial_year TEXT NOT NULL,
  order_id INTEGER NOT NULL UNIQUE REFERENCES sales_orders(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  invoice_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  place_of_supply TEXT NOT NULL,
  supply_type TEXT NOT NULL CHECK (supply_type IN ('INTRA_STATE', 'INTER_STATE')),
  taxable_paise INTEGER NOT NULL,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'CANCELLED')),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  hsn_code TEXT NOT NULL,
  description TEXT NOT NULL,
  qty_packets INTEGER NOT NULL,
  rate_paise INTEGER NOT NULL,
  taxable_paise INTEGER NOT NULL,
  gst_rate_bps INTEGER NOT NULL,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credit_note_number TEXT NOT NULL UNIQUE,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  reason TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS dispatches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dispatch_number TEXT NOT NULL UNIQUE,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  order_id INTEGER NOT NULL REFERENCES sales_orders(id),
  dispatch_date TEXT NOT NULL,
  vehicle_no TEXT,
  notes TEXT,
  dispatched_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS dispatch_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dispatch_id INTEGER NOT NULL REFERENCES dispatches(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty_packets INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('UPI', 'NEFT', 'RTGS', 'CHEQUE', 'CASH')),
  reference_no TEXT NOT NULL,
  notes TEXT,
  recorded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stock_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_type TEXT NOT NULL CHECK (item_type IN ('MATERIAL', 'PRODUCT')),
  item_id INTEGER NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'OPENING_STOCK',
    'PURCHASE_RECEIPT',
    'PRODUCTION_ISSUE',
    'PRODUCTION_OUTPUT',
    'SALES_DISPATCH',
    'SALES_RETURN',
    'PURCHASE_RETURN',
    'STOCK_ADJUSTMENT',
    'DAMAGE',
    'SCRAP'
  )),
  qty_delta_milli INTEGER NOT NULL,
  unit TEXT NOT NULL,
  unit_cost_millipaise INTEGER NOT NULL DEFAULT 0,
  total_cost_millipaise INTEGER NOT NULL DEFAULT 0,
  reference_type TEXT NOT NULL,
  reference_id INTEGER NOT NULL,
  reference_doc TEXT NOT NULL,
  batch_no TEXT,
  expiry_date TEXT,
  reason TEXT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stock_balances (
  item_type TEXT NOT NULL CHECK (item_type IN ('MATERIAL', 'PRODUCT')),
  item_id INTEGER NOT NULL,
  qty_milli INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (item_type, item_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  username TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_stock_ledger_item ON stock_ledger(item_type, item_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_ledger_ref ON stock_ledger(reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON sales_orders(status, order_date);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id, invoice_date);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity, entity_id, created_at);
