import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';
import { runInTransaction } from './db.ts';
import { toMilliQty, toMillipaise, toPaise } from '../src/shared/decimal.ts';

export function seedDatabase(db: DatabaseSync, options: { reset?: boolean } = {}): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0 && !options.reset) {
    return;
  }

  runInTransaction(db, () => {
    if (options.reset) {
      db.exec(`
        DELETE FROM audit_logs;
        DELETE FROM stock_ledger;
        DELETE FROM stock_balances;
        DELETE FROM payments;
        DELETE FROM dispatch_items;
        DELETE FROM dispatches;
        DELETE FROM credit_notes;
        DELETE FROM invoice_items;
        DELETE FROM invoices;
        DELETE FROM invoice_sequences;
        DELETE FROM sales_order_items;
        DELETE FROM sales_orders;
        DELETE FROM production_material_issues;
        DELETE FROM production_runs;
        DELETE FROM purchase_items;
        DELETE FROM purchases;
        DELETE FROM product_boms;
        DELETE FROM bom_ingredients;
        DELETE FROM bom_headers;
        DELETE FROM customer_price_lists;
        DELETE FROM products;
        DELETE FROM materials;
        DELETE FROM suppliers;
        DELETE FROM customers;
        DELETE FROM users;
        DELETE FROM system_settings;
        DELETE FROM sqlite_sequence;
      `);
    }

    // 1. System Settings
    const settings = [
      ['factory_name', 'Kaveri Heritage Foods Pvt. Ltd.'],
      ['factory_state', 'Tamil Nadu'],
      ['factory_gstin', '33AAACN4821K1Z5'],
      ['factory_address', 'Plot 14, SIDCO Industrial Estate, Thuvakudi, Tiruchirappalli, Tamil Nadu - 620015'],
      ['variance_tolerance_bps', '300'],
      ['financial_year', '2026-27'],
    ];
    const insertSetting = db.prepare(
      'INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)'
    );
    for (const [k, v] of settings) {
      insertSetting.run(k, v);
    }

    // 2. Users (Demo roles with scrypt password hashing)
    const demoPassHash = hashPassword('Demo@1234');
    const insertUser = db.prepare(
      'INSERT INTO users (username, email, full_name, password_hash, role) VALUES (?, ?, ?, ?, ?)'
    );
    const salesmanA = Number(
      insertUser.run('salesman_a', 'salesman.a@nexora.local', 'Arjun Kumar (Salesman A)', demoPassHash, 'SALESMAN')
        .lastInsertRowid
    );
    const salesmanB = Number(
      insertUser.run('salesman_b', 'salesman.b@nexora.local', 'Karthik Raj (Salesman B)', demoPassHash, 'SALESMAN')
        .lastInsertRowid
    );
    const adminId = Number(
      insertUser.run('admin', 'admin@nexora.local', 'Priya Sundaram (Factory Admin)', demoPassHash, 'ADMIN')
        .lastInsertRowid
    );
    insertUser.run('production', 'production@nexora.local', 'Murugan V (Production Supervisor)', demoPassHash, 'PRODUCTION');
    insertUser.run('accountant', 'accountant@nexora.local', 'Lakshmi Narayanan (Auditor)', demoPassHash, 'ACCOUNTANT');
    insertUser.run('owner', 'owner@nexora.local', 'Senthil Nathan (Factory Owner)', demoPassHash, 'OWNER');

    // 3. Customers (Section 5 Benchmark + Realistic regional retailers/distributors)
    const insertCustomer = db.prepare(`
      INSERT INTO customers (code, name, customer_type, gstin, state, billing_address, shipping_address, phone, credit_limit_paise, payment_terms, assigned_salesman_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertCustomer.run(
      'CUST-RET-A',
      'Retailer A (Trichy Supermart)',
      'RETAILER',
      '33AABCR1042M1Z2',
      'Tamil Nadu',
      '42 Salai Road, Woraiyur, Tiruchirappalli, Tamil Nadu - 620003',
      '42 Salai Road, Woraiyur, Tiruchirappalli, Tamil Nadu - 620003',
      '+91 98421 11204',
      toPaise(50000),
      'Net 15',
      salesmanA
    );
    insertCustomer.run(
      'CUST-DIST-B',
      'Distributor B (Bengaluru Foods)',
      'DISTRIBUTOR',
      '29AABCD7731P1Z9',
      'Karnataka',
      '18 APMC Yard, Yeshwanthpur, Bengaluru, Karnataka - 560022',
      '18 APMC Yard, Yeshwanthpur, Bengaluru, Karnataka - 560022',
      '+91 98450 77891',
      toPaise(150000),
      'Net 30',
      salesmanB
    );
    insertCustomer.run(
      'CUST-RET-C',
      'Madurai Meenakshi Grocers',
      'RETAILER',
      '33AAECM2210R1Z4',
      'Tamil Nadu',
      '7 West Masi Street, Madurai, Tamil Nadu - 625001',
      '7 West Masi Street, Madurai, Tamil Nadu - 625001',
      '+91 94431 44512',
      toPaise(40000),
      'Net 15',
      salesmanA
    );

    // 4. Suppliers
    const insertSupplier = db.prepare(`
      INSERT INTO suppliers (code, name, gstin, state, address, phone)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertSupplier.run(
      'SUP-001',
      'Kaveri Agro Mills',
      '33AAACK8812N1Z1',
      'Tamil Nadu',
      '105 Mill Road, Erode, Tamil Nadu - 638001',
      '+91 98422 33011'
    );
    insertSupplier.run(
      'SUP-002',
      'Cauvery Oils & Packaging',
      '33AAACC5519B1Z7',
      'Tamil Nadu',
      '88 Industrial Nagar, Karur, Tamil Nadu - 639002',
      '+91 97890 66120'
    );

    // 5. Raw Materials & Packaging Materials (Exact Section 5 Master Data)
    const insertMaterial = db.prepare(`
      INSERT INTO materials (code, name, category, unit, standard_rate_paise, weighted_avg_rate_millipaise, reorder_level_milli)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const flourId = Number(
      insertMaterial.run('RM-FLOUR', 'Flour (Rice & Besan Blend)', 'RAW_MATERIAL', 'kg', toPaise(42), toMillipaise(42), toMilliQty(50))
        .lastInsertRowid
    );
    const oilId = Number(
      insertMaterial.run('RM-OIL', 'Cooking Oil', 'RAW_MATERIAL', 'litre', toPaise(140), toMillipaise(140), toMilliQty(15))
        .lastInsertRowid
    );
    const spiceId = Number(
      insertMaterial.run('RM-SPICE', 'Salt & Spice Mix', 'RAW_MATERIAL', 'kg', toPaise(200), toMillipaise(200), toMilliQty(2))
        .lastInsertRowid
    );
    const pouch200Id = Number(
      insertMaterial.run('PKG-PCH-200', '200 g Pouch', 'PACKAGING', 'piece', toPaise(2.5), toMillipaise(2.5), toMilliQty(200))
        .lastInsertRowid
    );
    const carton20Id = Number(
      insertMaterial.run('PKG-CTN-20', 'Carton (holds 20 packets)', 'PACKAGING', 'piece', toPaise(15), toMillipaise(15), toMilliQty(10))
        .lastInsertRowid
    );
    const pouch500Id = Number(
      insertMaterial.run('PKG-PCH-500', '500 g Pouch', 'PACKAGING', 'piece', toPaise(4.0), toMillipaise(4.0), toMilliQty(100))
        .lastInsertRowid
    );
    const carton10Id = Number(
      insertMaterial.run('PKG-CTN-10', 'Carton (holds 10 packets of 500 g)', 'PACKAGING', 'piece', toPaise(18), toMillipaise(18), toMilliQty(8))
        .lastInsertRowid
    );

    // 6. Products (Murukku 200 g benchmark + Murukku 500 g sharing the same BOM recipe)
    const insertProduct = db.prepare(`
      INSERT INTO products (sku, name, category, pack_size_grams, unit, packets_per_carton, selling_price_paise, gst_rate_bps, hsn_code)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const murukku200Id = Number(
      insertProduct.run('MRK-200G', 'Murukku 200 g', 'Savouries', 200, 'packet', 20, toPaise(50), 500, '21069099')
        .lastInsertRowid
    );
    const murukku500Id = Number(
      insertProduct.run('MRK-500G', 'Murukku 500 g', 'Savouries', 500, 'packet', 10, toPaise(120), 500, '21069099')
        .lastInsertRowid
    );

    // 7. BOM Header & Shared Recipe Mapping
    const bomId = Number(
      db
        .prepare(
          `INSERT INTO bom_headers (code, name, version, effective_date, is_active, notes)
           VALUES (?, ?, ?, date('now'), 1, ?)`
        )
        .run(
          'BOM-MRK-V1',
          'Traditional Butter Murukku Base Recipe',
          '1.0',
          '40 kg flour base recipe shared across 200 g (200 pkts) and 500 g (80 pkts) pack sizes with separate packaging.'
        )
        .lastInsertRowid
    );

    const insertBomIngredient = db.prepare(
      'INSERT INTO bom_ingredients (bom_id, material_id, qty_per_batch_milli, unit) VALUES (?, ?, ?, ?)'
    );
    insertBomIngredient.run(bomId, flourId, toMilliQty(40), 'kg');
    insertBomIngredient.run(bomId, oilId, toMilliQty(10), 'litre');
    insertBomIngredient.run(bomId, spiceId, toMilliQty(1.2), 'kg');

    const insertProductBom = db.prepare(`
      INSERT INTO product_boms (product_id, bom_id, expected_output_packets, pouch_material_id, pouch_qty_per_batch_milli, carton_material_id, carton_qty_per_batch_milli)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertProductBom.run(murukku200Id, bomId, 200, pouch200Id, toMilliQty(200), carton20Id, toMilliQty(10));
    insertProductBom.run(murukku500Id, bomId, 80, pouch500Id, toMilliQty(80), carton10Id, toMilliQty(8));

    // 8. Opening Stock via Immutable Stock Ledger + Reconciled Balances
    const insertLedger = db.prepare(`
      INSERT INTO stock_ledger (
        item_type, item_id, movement_type, qty_delta_milli, unit,
        unit_cost_millipaise, total_cost_millipaise,
        reference_type, reference_id, reference_doc, batch_no, expiry_date, reason, user_id
      ) VALUES (?, ?, 'OPENING_STOCK', ?, ?, ?, ?, 'OPENING', 0, 'OPENING-BAL-FY26-27', ?, ?, ?, ?)
    `);
    const insertBalance = db.prepare(
      'INSERT INTO stock_balances (item_type, item_id, qty_milli, unit) VALUES (?, ?, ?, ?)'
    );

    const openingMaterials: Array<[number, number, string, number, string, string]> = [
      [flourId, toMilliQty(100), 'kg', toMillipaise(42), 'OB-FLR-01', '2027-05-31'],
      [oilId, toMilliQty(30), 'litre', toMillipaise(140), 'OB-OIL-01', '2027-06-30'],
      [spiceId, toMilliQty(5), 'kg', toMillipaise(200), 'OB-SPC-01', '2027-09-30'],
      [pouch200Id, toMilliQty(500), 'piece', toMillipaise(2.5), 'OB-PCH200-01', '2028-12-31'],
      [carton20Id, toMilliQty(30), 'piece', toMillipaise(15), 'OB-CTN20-01', '2028-12-31'],
      [pouch500Id, toMilliQty(200), 'piece', toMillipaise(4), 'OB-PCH500-01', '2028-12-31'],
      [carton10Id, toMilliQty(15), 'piece', toMillipaise(18), 'OB-CTN10-01', '2028-12-31'],
    ];

    for (const [matId, qtyMilli, unit, rateMillipaise, batchNo, expiry] of openingMaterials) {
      const totalCostMillipaise = Math.round((qtyMilli / 1000) * rateMillipaise);
      insertLedger.run(
        'MATERIAL',
        matId,
        qtyMilli,
        unit,
        rateMillipaise,
        totalCostMillipaise,
        batchNo,
        expiry,
        'Section 5 Benchmark Opening Stock',
        adminId
      );
      insertBalance.run('MATERIAL', matId, qtyMilli, unit);
    }

    // Finished goods opening stock: 50 packets of Murukku 200 g, 10 packets of Murukku 500 g
    insertLedger.run(
      'PRODUCT',
      murukku200Id,
      toMilliQty(50),
      'packet',
      toMillipaise(31),
      Math.round(50 * toMillipaise(31)),
      'OB-FG-MRK200',
      '2027-03-31',
      'Section 5 Benchmark Opening Finished Goods',
      adminId
    );
    insertBalance.run('PRODUCT', murukku200Id, toMilliQty(50), 'packet');

    insertLedger.run(
      'PRODUCT',
      murukku500Id,
      toMilliQty(10),
      'packet',
      toMillipaise(75),
      Math.round(10 * toMillipaise(75)),
      'OB-FG-MRK500',
      '2027-03-31',
      'Opening Finished Goods (500 g pack variant)',
      adminId
    );
    insertBalance.run('PRODUCT', murukku500Id, toMilliQty(10), 'packet');

    // Initialize FY invoice sequence
    db.prepare('INSERT INTO invoice_sequences (financial_year, last_seq) VALUES (?, 0)').run('2026-27');

    // Audit log for system initialization
    db.prepare(
      `INSERT INTO audit_logs (user_id, username, user_role, action, entity, entity_id, previous_value, new_value)
       VALUES (?, 'admin', 'ADMIN', 'SEED_INITIALIZE', 'SYSTEM', 'BENCHMARK_MASTER', NULL, ?)`
    ).run(adminId, JSON.stringify({ note: 'Loaded Section 5 Master Data and Opening Balances' }));
  });
}
