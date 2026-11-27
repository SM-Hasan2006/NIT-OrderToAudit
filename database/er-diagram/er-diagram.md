# NEXORA Entity-Relationship Diagram

```
users (id, username, role)
  ├──< sales_orders (id, order_number, customer_id, salesman_id, status)
  │      ├──< sales_order_items (product_id, qty_packets, unit_price_paise)
  │      └─── invoices (id, invoice_number, financial_year, supply_type, total_paise)
  │             ├──< invoice_items (product_id, hsn_code, cgst_paise, sgst_paise, igst_paise)
  │             ├──< dispatches ──< dispatch_items (product_id, qty_packets)
  │             ├──< payments (receipt_number, amount_paise, payment_mode)
  │             └──< credit_notes (credit_note_number, amount_paise, reason)
  │
  ├──< purchases (id, grn_number, supplier_id, total_amount_paise)
  │      └──< purchase_items (material_id, qty_milli, rate_paise, batch_no, expiry_date)
  │
  └──< production_runs (id, run_number, product_id, bom_id, actual_good_packets, cost_per_packet_millipaise)
         └──< production_material_issues (material_id, planned_qty_milli, actual_qty_milli, variance_bps)

bom_headers ──< bom_ingredients >── materials
     └──< product_boms >── products

stock_ledger (IMMUTABLE: item_type, item_id, movement_type, qty_delta_milli, reference_type, reference_id, reference_doc)
  └── reconciles 1:1 ──> stock_balances (item_type, item_id, qty_milli)

audit_logs (user_id, action, entity, entity_id, previous_value, new_value, created_at)
```
