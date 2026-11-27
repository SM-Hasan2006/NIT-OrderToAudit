# NEXORA — Order-to-Audit Manufacturing ERP System

**From Every Order to Every Audit.**  
Prototype built for the **Centre for Digital Infrastructure, NIT Tiruchirappalli** internship problem statement.

## 1. Business Problem & Solution Overview

Small-scale packaged South Indian snack manufacturers (murukku, mixture, chips, sweets) often run field sales over WhatsApp/phone, billing in one tool, stock in paper notebooks, and month-end GST/audit compilation manually. NEXORA connects both operational loops in a single transactional SQLite ledger:

- **Sales Loop**: Field Salesman Mobile Order (with offline queue & sync) → Admin Stock Check & Approval → FY-Sequential GST Tax Invoice (CGST+SGST vs IGST) → Dispatch (deducts FG stock) → Payments & Receivables Ageing.
- **Production Loop**: Raw Material Purchase (GRN) → Weighted-Average Valuation → Recipe-Driven Bill of Materials (BOM, supporting multiple pack sizes like 200 g & 500 g sharing a base recipe) → Atomic Production Run (deducts raw & packaging, credits finished goods) → Planned-vs-Actual Consumption & Yield Variance Alerts → Cost per Good Packet & Margin.

## 2. Technology Stack & Justification

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4 (Cyberpunk Neon Dark & Light themes), React Router, Recharts, jsPDF + jspdf-autotable (GST Tax Invoice & Report PDFs), SheetJS `xlsx` (Excel exports).
- **Backend**: Node.js + Express + TypeScript (`tsx`) REST API with `scrypt` password hashing, HMAC-SHA256 Bearer session tokens, Zod validation, and server-side RBAC.
- **Database**: Relational SQLite (`node:sqlite`) with WAL mode, `PRAGMA foreign_keys = ON`, `BEGIN IMMEDIATE` atomic transactions, integer-paisa & milli-unit fixed-point arithmetic (zero float drift), and an immutable `stock_ledger`.
- **Why this stack**: A unified TypeScript + Express + SQLite stack deploys with zero external daemon dependencies (`npm run dev`), enforces strict ACID transactions and fixed-point decimal arithmetic, and runs the complete field-mobile + factory-desktop workflow in one server.

## 3. Setup & Run Instructions

```bash
# 1. Install dependencies
npm install

# 2. Run automated test suite (unit, tax, BOM, rollback, and full 9-step benchmark)
npm test

# 3. Start full-stack server on http://localhost:3000
npm run dev

# 4. Production build & start
npm run build
npm run start
```

## 4. Demo Login Credentials

All seeded demo accounts use password **`Demo@1234`** (hashed via `scrypt` with random per-user salt):

| Role | Username | Capabilities |
| --- | --- | --- |
| **Owner** | `owner` | Executive KPIs, charts, variance alerts, benchmark verification |
| **Factory Admin** | `admin` | Order approval, stock checks, GST invoicing, PDF/WhatsApp, dispatch, payments, credit notes |
| **Production Supervisor** | `production` | Raw purchases (GRN), shared BOM recipes, production runs, wastage, cost/packet |
| **Salesman A (TN)** | `salesman_a` | Mobile-first order capture, offline queue & sync, order tracking |
| **Salesman B (KA)** | `salesman_b` | Mobile-first order capture for interstate distributors |
| **Accountant / Auditor** | `accountant` | Read-only access to all 16 reports + CSV, Excel, PDF exports & audit trail |

## 5. Section 5 Benchmark Verification Results

Running **Benchmark Scenario (Steps 1–9)** via `npm test` or the Owner Dashboard **Run Benchmark** button yields:

| Check | Expected | NEXORA Computed Result |
| --- | --- | --- |
| Flour closing balance | 120 kg (100 + 60 − 40) | **120 kg** |
| Cooking oil closing balance | 19.5 L (30 − 10.5) | **19.5 L** |
| 200 g pouches closing | 306 pcs (500 − 188 − 6) | **306 pcs** |
| Cartons closing | 21 pcs (30 − 9) | **21 pcs** |
| Finished goods after run | 238 packets (50 + 188) | **238 packets** |
| Finished goods after Retailer A dispatch | 88 packets (238 − 150) | **88 packets** |
| Yield variance | −6% (188 vs 200), flagged | **−6.0% (CRITICAL)** |
| Oil consumption variance | +5% (10.5 vs 10 L), flagged | **+5.0% (WARNING)** |
| Retailer A GST Invoice | ₹7,500 + ₹187.50 CGST + ₹187.50 SGST = ₹7,875 | **₹7,875.00** (`NX/2026-27/0001`) |
| Retailer A outstanding | ₹3,875 (after ₹4,000 payment) | **₹3,875.00** |
| Distributor B order | Shortage of 32 pkts flagged; IGST applies | **Shortage 32 pkts · 5% IGST (₹300.00)** |
| Cost per good packet | Weighted Avg + Overheads | **₹31.14 / packet** (Total ₹5,855 / 188 pkts) |

### Costing Assumptions (Weighted Average)
- **Flour weighted average**: `(100 kg × ₹42 + 60 kg × ₹45) / 160 kg = ₹43.125/kg`.
- **Material & packaging**: Flour `40 × 43.125 = ₹1,725`, Oil `10.5 × 140 = ₹1,470`, Spice `1.2 × 200 = ₹240`, Pouches `194 × 2.50 = ₹485` (188 good + 6 damaged), Cartons `9 × 15 = ₹135` → **₹4,055**.
- **Overheads (Direct Allocation to Run)**: Labour `₹1,200` + Gas/Power `₹600` = **₹1,800**.
- **Total Run Cost**: `₹5,855 / 188 good packets = ₹31.1436 ≈ ₹31.14/packet` (Gross Margin `37.7%` vs `₹50.00` pre-tax price).

## 6. Known Limitations & Future Scope
- GST summary maps to GSTR-1/GSTR-3B outward supply tables for auditor preparation; direct NIC e-Invoice / GSTN API submission is out of scope.
- Tally XML export is omitted in favor of standard CSV, `.xlsx`, and PDF registers.
