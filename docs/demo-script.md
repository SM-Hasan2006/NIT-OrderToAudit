# NEXORA ERP — Section 5 Benchmark Demo Script (Under 8 Minutes)

1. **0:00–0:45 — Login & Opening Stock Baseline (`owner`)**
   - Sign in as Factory Owner (`owner` / `Demo@1234`), toggle Light/Dark mode, and open **Stock & Ledger** to show opening balances: Flour `100 kg`, Oil `30 L`, Spice `5 kg`, 200 g Pouches `500`, Cartons `30`, Finished Murukku 200 g `50 packets`.

2. **0:45–1:45 — Step 1: Raw Material Purchase (`production`)**
   - Switch to Production Supervisor (`production`). Open **Raw Purchases (GRN)** and record `60 kg` Flour from Kaveri Agro Mills at `₹45/kg`.
   - Show Flour stock updates to `160 kg` and Weighted Average Rate updates to `₹43.125/kg`.

3. **1:45–3:15 — Steps 2, 3 & 8: BOM Production Run, Variance & Costing (`production`)**
   - Open **Log Production Run**, select `Murukku 200 g` (1 batch = 200 expected).
   - Enter actual consumption: Flour `40 kg`, Oil `10.5 L` (+5% variance highlighted), Spice `1.2 kg`.
   - Enter Output `188 good packets` (-6% yield variance highlighted), `6 damaged pouches`, `9 cartons used`, Labour `₹1,200`, Gas/Power `₹600`.
   - Confirm run. Inspect **Run History & Cost**: Total Run Cost `₹5,855`, Cost per Packet `₹31.14`, Flour `120 kg`, Oil `19.5 L`, Pouches `306`, Cartons `21`, FG Stock `238 packets`.

4. **3:15–4:15 — Step 4: Salesman A Mobile Order (`salesman_a`)**
   - Sign in as `salesman_a` (resize or view mobile layout).
   - Pick `Retailer A (Trichy Supermart)`, tap `150 pkts` of Murukku 200 g, show CGST+SGST preview (`₹7,875`), and submit. Also briefly toggle Offline Capture mode to demonstrate weak-network queue & sync.

5. **4:15–5:30 — Steps 5 & 7: Admin Approval, GST Invoice PDF, Dispatch & Payment (`admin`)**
   - Sign in as `admin`. Open **Orders & GST Billing**, verify `238 >= 150` stock coverage, Approve, and Generate GST Invoice (`NX/2026-27/0001`: `₹7,500 + ₹187.50 CGST + ₹187.50 SGST = ₹7,875`).
   - Download the **Tax Invoice PDF**, then **Record Dispatch** (`150 pkts` → FG drops to `88 packets`).
   - Record Payment of `₹4,000` via UPI → Outstanding updates to `₹3,875`.

6. **5:30–6:30 — Step 6: Salesman B Interstate Order & Stock Shortage (`salesman_b` → `admin`)**
   - Sign in as `salesman_b`, submit order for `Distributor B (Bengaluru Foods, Karnataka)` for `120 packets`.
   - Switch to `admin` to show **Shortage of 32 packets** flagged (`120` ordered vs `88` available), full approval blocked, and **5% IGST (`₹300`)** rule previewed.

7. **6:30–7:45 — Step 9: Auditor Reports & Benchmark Scorecard (`accountant` & `owner`)**
   - Sign in as `accountant` (Read-Only Auditor), open Sales Register, GSTR-1/3B Summary, Stock Ledger, Production Variance, and Receivables Ageing, and export Excel/CSV/PDF.
   - Open `owner` Dashboard to show all **12/12 Section 5 Benchmark Checks = PASS**.
