import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { downloadCsv, downloadExcel, downloadReportPdf } from '../utils/exportUtils.ts';
import { formatINR, formatQty } from '../shared/decimal.ts';
import type { InvoiceDto, ProductionRunDto } from '../shared/types.ts';

interface ReportsBundle {
  salesRegister: InvoiceDto[];
  customerWiseSales: Array<{
    id: number;
    code: string;
    name: string;
    customer_type: string;
    state: string;
    gstin: string;
    invoice_count: number;
    taxable_paise: number;
    tax_paise: number;
    total_paise: number;
  }>;
  productWiseSales: Array<{
    id: number;
    sku: string;
    name: string;
    hsn_code: string;
    qty_packets: number;
    taxable_paise: number;
    tax_paise: number;
    total_paise: number;
  }>;
  gstSummary: Array<{
    supply_type: string;
    place_of_supply: string;
    invoice_count: number;
    taxable_paise: number;
    cgst_paise: number;
    sgst_paise: number;
    igst_paise: number;
    total_paise: number;
  }>;
  purchaseRegister: Array<{
    id: number;
    grn_number: string;
    purchase_date: string;
    supplier_invoice_no: string;
    supplier_name: string;
    material_name: string;
    qty_milli: number;
    unit: string;
    rate_paise: number;
    amount_paise: number;
  }>;
  materialStockSummary: Array<{
    id: number;
    code: string;
    name: string;
    category: string;
    unit: string;
    weighted_avg_rate_millipaise: number;
    opening_milli: number;
    receipts_milli: number;
    issues_milli: number;
    adjustments_milli: number;
    closing_milli: number;
  }>;
  finishedGoodsStockSummary: Array<{
    id: number;
    sku: string;
    name: string;
    opening_milli: number;
    produced_milli: number;
    dispatched_milli: number;
    adjustments_milli: number;
    closing_milli: number;
  }>;
  productionRuns: ProductionRunDto[];
  payments: Array<{
    id: number;
    receipt_number: string;
    payment_date: string;
    customer_name: string;
    invoice_number: string;
    payment_mode: string;
    reference_no: string;
    amount_paise: number;
  }>;
  ageingBuckets: Array<{
    invoiceNumber: string;
    invoiceDate: string;
    dueDate: string;
    customerName: string;
    totalPaise: number;
    paidPaise: number;
    outstandingPaise: number;
    ageDays: number;
    bucket: string;
  }>;
  auditLogs: Array<{
    id: number;
    username: string;
    user_role: string;
    action: string;
    entity: string;
    entity_id: string;
    created_at: string;
  }>;
}

export function AuditorReportsPage() {
  const { apiFetch, user } = useAuth();
  const { pushToast } = useToast();

  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2027-12-31');
  const [tab, setTab] = useState<
    'sales' | 'gst' | 'purchases' | 'stock' | 'production' | 'receivables' | 'audit'
  >('sales');
  const [data, setData] = useState<ReportsBundle | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ReportsBundle>(
        `/api/reports?fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}`
      );
      setData(res);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, fromDate, pushToast, toDate]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const buildExportPayload = (): {
    filename: string;
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  } | null => {
    if (!data) return null;
    switch (tab) {
      case 'sales':
        return {
          filename: 'nexora-sales-register',
          title: 'Sales Register',
          headers: ['Invoice No', 'Date', 'Customer', 'State', 'Supply', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total', 'Status'],
          rows: data.salesRegister.map((i) => [
            i.invoiceNumber,
            i.invoiceDate,
            i.customerName,
            i.placeOfSupply,
            i.supplyType,
            (i.taxablePaise / 100).toFixed(2),
            (i.cgstPaise / 100).toFixed(2),
            (i.sgstPaise / 100).toFixed(2),
            (i.igstPaise / 100).toFixed(2),
            (i.totalPaise / 100).toFixed(2),
            i.status,
          ]),
        };
      case 'gst':
        return {
          filename: 'nexora-gst-summary',
          title: 'GST Outward Supply Summary (GSTR-1 / 3B Mapping)',
          headers: ['Supply Type', 'Place of Supply', 'Invoices', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total Value'],
          rows: data.gstSummary.map((g) => [
            g.supply_type,
            g.place_of_supply,
            g.invoice_count,
            (g.taxable_paise / 100).toFixed(2),
            (g.cgst_paise / 100).toFixed(2),
            (g.sgst_paise / 100).toFixed(2),
            (g.igst_paise / 100).toFixed(2),
            (g.total_paise / 100).toFixed(2),
          ]),
        };
      case 'purchases':
        return {
          filename: 'nexora-purchase-register',
          title: 'Purchase Register',
          headers: ['GRN', 'Date', 'Supplier', 'Inv Ref', 'Material', 'Qty', 'Unit', 'Rate', 'Amount'],
          rows: data.purchaseRegister.map((p) => [
            p.grn_number,
            p.purchase_date,
            p.supplier_name,
            p.supplier_invoice_no,
            p.material_name,
            p.qty_milli / 1000,
            p.unit,
            (p.rate_paise / 100).toFixed(2),
            (p.amount_paise / 100).toFixed(2),
          ]),
        };
      case 'stock':
        return {
          filename: 'nexora-stock-summary',
          title: 'Stock Summary (Raw, Packaging & Finished Goods)',
          headers: ['Item', 'Category', 'Opening', 'Receipts/Prod', 'Issues/Dispatch', 'Adj', 'Closing', 'Unit'],
          rows: [
            ...data.materialStockSummary.map((m) => [
              m.name,
              m.category,
              m.opening_milli / 1000,
              m.receipts_milli / 1000,
              m.issues_milli / 1000,
              m.adjustments_milli / 1000,
              m.closing_milli / 1000,
              m.unit,
            ]),
            ...data.finishedGoodsStockSummary.map((f) => [
              f.name,
              'FINISHED_GOODS',
              f.opening_milli / 1000,
              f.produced_milli / 1000,
              f.dispatched_milli / 1000,
              f.adjustments_milli / 1000,
              f.closing_milli / 1000,
              'packet',
            ]),
          ],
        };
      case 'production':
        return {
          filename: 'nexora-production-costing',
          title: 'Production, Variance & Cost-Per-Packet Report',
          headers: ['Run No', 'Date', 'Product', 'Expected', 'Actual Good', 'Yield Var %', 'Total Cost', 'Cost/Packet'],
          rows: data.productionRuns.map((r) => [
            r.runNumber,
            r.runDate,
            r.productName,
            r.expectedOutputPackets,
            r.actualGoodPackets,
            (r.yieldVarianceBps / 100).toFixed(1),
            (r.totalCostPaise / 100).toFixed(2),
            (r.costPerPacketMillipaise / 1000).toFixed(2),
          ]),
        };
      case 'receivables':
        return {
          filename: 'nexora-receivables-ageing',
          title: 'Receivables Outstanding & Ageing Report',
          headers: ['Invoice', 'Date', 'Due Date', 'Customer', 'Total', 'Paid', 'Outstanding', 'Age Days', 'Bucket'],
          rows: data.ageingBuckets.map((a) => [
            a.invoiceNumber,
            a.invoiceDate,
            a.dueDate,
            a.customerName,
            (a.totalPaise / 100).toFixed(2),
            (a.paidPaise / 100).toFixed(2),
            (a.outstandingPaise / 100).toFixed(2),
            a.ageDays,
            a.bucket,
          ]),
        };
      case 'audit':
        return {
          filename: 'nexora-audit-trail',
          title: 'System Audit Trail',
          headers: ['ID', 'User', 'Role', 'Action', 'Entity', 'Entity ID', 'Timestamp'],
          rows: data.auditLogs.map((l) => [
            l.id,
            l.username,
            l.user_role,
            l.action,
            l.entity,
            l.entity_id,
            l.created_at,
          ]),
        };
    }
  };

  const handleExport = (kind: 'csv' | 'xlsx' | 'pdf') => {
    const payload = buildExportPayload();
    if (!payload) return;
    if (kind === 'csv') {
      downloadCsv(payload.filename, payload.headers, payload.rows);
    } else if (kind === 'xlsx') {
      downloadExcel(payload.filename, payload.title, payload.headers, payload.rows);
    } else {
      downloadReportPdf(
        payload.filename,
        payload.title,
        `Period: ${fromDate} to ${toDate}`,
        payload.headers,
        payload.rows
      );
    }
    pushToast('success', `Exported ${payload.title} as ${kind.toUpperCase()}.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-display font-bold tracking-tight">
              Monthly Auditor & GST Reports
            </h1>
            {user?.role === 'ACCOUNTANT' && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6D54E8] dark:text-[#9D8CFF]">
                <Lock className="w-3.5 h-3.5" /> Read-Only Access
              </span>
            )}
          </div>
          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-1">
            Persisted registers reconciled to the general stock ledger and GST outward tax tables
          </p>
        </div>

        {/* Date Filter & Export Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#1A122E]"
          />
          <span className="text-xs text-[#5C4E7A]">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#1A122E]"
          />
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#1A122E] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#1A122E] cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" /> Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#D629AC] dark:bg-[#F34BCB] text-white cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" /> PDF
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] w-fit">
        {[
          { id: 'sales', label: 'Sales Register' },
          { id: 'gst', label: 'GST (GSTR-1/3B)' },
          { id: 'purchases', label: 'Purchase Register' },
          { id: 'stock', label: 'Stock Summary' },
          { id: 'production', label: 'Production & Costing' },
          { id: 'receivables', label: 'Payments & Ageing' },
          { id: 'audit', label: 'Audit Trail' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? 'bg-[#6D54E8] text-white'
                : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading || !data ? (
        <div className="h-56 rounded-xl bg-white/60 dark:bg-[#1A122E] animate-pulse" />
      ) : (
        <div className="space-y-6">
          {tab === 'sales' && (
            <>
              <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                <h2 className="text-sm font-display font-bold mb-3">Sales Register</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                        <th className="py-2 pr-3">Invoice</th>
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 pr-3">Customer</th>
                        <th className="py-2 pr-3">Place of Supply</th>
                        <th className="py-2 pr-3 text-right">Taxable</th>
                        <th className="py-2 pr-3 text-right">CGST+SGST / IGST</th>
                        <th className="py-2 pr-3 text-right">Total</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                      {data.salesRegister.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-2.5 pr-3 font-mono font-bold">{inv.invoiceNumber}</td>
                          <td className="py-2.5 pr-3">{inv.invoiceDate}</td>
                          <td className="py-2.5 pr-3">{inv.customerName}</td>
                          <td className="py-2.5 pr-3">{inv.placeOfSupply}</td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                            {formatINR(inv.taxablePaise)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                            {formatINR(inv.cgstPaise + inv.sgstPaise + inv.igstPaise)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                            {formatINR(inv.totalPaise)}
                          </td>
                          <td className="py-2.5 text-right">
                            <StatusBadge status={inv.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                  <h2 className="text-sm font-display font-bold mb-3">Customer-Wise Sales</h2>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                        <th className="py-2">Customer</th>
                        <th className="py-2 text-right">Invoices</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                      {data.customerWiseSales.map((c) => (
                        <tr key={c.id}>
                          <td className="py-2 font-semibold">{c.name}</td>
                          <td className="py-2 text-right font-mono">{c.invoice_count}</td>
                          <td className="py-2 text-right font-mono font-bold tabular-nums">
                            {formatINR(c.total_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                  <h2 className="text-sm font-display font-bold mb-3">Product-Wise Sales</h2>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                        <th className="py-2">Product</th>
                        <th className="py-2 text-right">Packets</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                      {data.productWiseSales.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 font-semibold">{p.name}</td>
                          <td className="py-2 text-right font-mono">{p.qty_packets}</td>
                          <td className="py-2 text-right font-mono font-bold tabular-nums">
                            {formatINR(p.total_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {tab === 'gst' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4">
              <div>
                <h2 className="text-sm font-display font-bold">
                  GST Outward Supplies Summary (GSTR-1 / GSTR-3B Table 3.1(a) Shape)
                </h2>
                <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5">
                  Prepared for monthly reconciliation and external filing. Does not directly submit
                  returns to the GST portal.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">Supply Type</th>
                      <th className="py-2 pr-3">Place of Supply</th>
                      <th className="py-2 pr-3 text-right">Invoices</th>
                      <th className="py-2 pr-3 text-right">Taxable Value</th>
                      <th className="py-2 pr-3 text-right">CGST</th>
                      <th className="py-2 pr-3 text-right">SGST</th>
                      <th className="py-2 pr-3 text-right">IGST</th>
                      <th className="py-2 text-right">Invoice Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {data.gstSummary.map((g, i) => (
                      <tr key={i}>
                        <td className="py-2.5 pr-3 font-mono font-bold">{g.supply_type}</td>
                        <td className="py-2.5 pr-3">{g.place_of_supply}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{g.invoice_count}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatINR(g.taxable_paise)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatINR(g.cgst_paise)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatINR(g.sgst_paise)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatINR(g.igst_paise)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold tabular-nums">
                          {formatINR(g.total_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'purchases' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <h2 className="text-sm font-display font-bold mb-3">Purchase Register</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">GRN</th>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Supplier</th>
                      <th className="py-2 pr-3">Material</th>
                      <th className="py-2 pr-3 text-right">Qty</th>
                      <th className="py-2 pr-3 text-right">Rate</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {data.purchaseRegister.map((p, i) => (
                      <tr key={i}>
                        <td className="py-2.5 pr-3 font-mono font-bold">{p.grn_number}</td>
                        <td className="py-2.5 pr-3">{p.purchase_date}</td>
                        <td className="py-2.5 pr-3">{p.supplier_name}</td>
                        <td className="py-2.5 pr-3">{p.material_name}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {formatQty(p.qty_milli, p.unit)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatINR(p.rate_paise)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold tabular-nums">
                          {formatINR(p.amount_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'stock' && (
            <div className="space-y-6">
              <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                <h2 className="text-sm font-display font-bold mb-3">
                  Raw & Packaging Stock Summary (Opening + Receipts − Issues ± Adj = Closing)
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                        <th className="py-2 pr-3">Item</th>
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 pr-3 text-right">Opening</th>
                        <th className="py-2 pr-3 text-right">Receipts</th>
                        <th className="py-2 pr-3 text-right">Issues / Dmg</th>
                        <th className="py-2 pr-3 text-right">Closing</th>
                        <th className="py-2 text-right">W.Avg Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                      {data.materialStockSummary.map((m) => (
                        <tr key={m.id}>
                          <td className="py-2.5 pr-3 font-semibold">{m.name}</td>
                          <td className="py-2.5 pr-3 font-mono text-[11px]">{m.category}</td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                            {formatQty(m.opening_milli, m.unit)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            +{formatQty(m.receipts_milli, m.unit)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-rose-500">
                            -{formatQty(m.issues_milli, m.unit)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                            {formatQty(m.closing_milli, m.unit)}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums">
                            ₹{(m.weighted_avg_rate_millipaise / 1000).toFixed(3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                <h2 className="text-sm font-display font-bold mb-3">Finished Goods Stock Summary</h2>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">Product</th>
                      <th className="py-2 pr-3 text-right">Opening</th>
                      <th className="py-2 pr-3 text-right">Produced</th>
                      <th className="py-2 pr-3 text-right">Dispatched</th>
                      <th className="py-2 text-right">Closing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {data.finishedGoodsStockSummary.map((f) => (
                      <tr key={f.id}>
                        <td className="py-2.5 pr-3 font-semibold">{f.name}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{f.opening_milli / 1000}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-emerald-600 dark:text-emerald-400">
                          +{f.produced_milli / 1000}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-rose-500">
                          -{f.dispatched_milli / 1000}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold">
                          {f.closing_milli / 1000} pkts
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'production' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <h2 className="text-sm font-display font-bold mb-3">
                Production, Variance & Cost-per-Packet Report
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">Run</th>
                      <th className="py-2 pr-3">Product</th>
                      <th className="py-2 pr-3 text-right">Expected / Actual</th>
                      <th className="py-2 pr-3 text-right">Yield Var</th>
                      <th className="py-2 pr-3 text-right">Material + Pkg</th>
                      <th className="py-2 pr-3 text-right">Labour + Overhead</th>
                      <th className="py-2 pr-3 text-right">Total Cost</th>
                      <th className="py-2 text-right">Cost / Packet</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {data.productionRuns.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold">{r.runNumber}</td>
                        <td className="py-2.5 pr-3">{r.productName}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {r.expectedOutputPackets} / {r.actualGoodPackets}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {(r.yieldVarianceBps / 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatINR(r.materialCostPaise + r.packagingCostPaise)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatINR(r.labourCostPaise + r.overheadCostPaise)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                          {formatINR(r.totalCostPaise)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold text-[#D629AC] dark:text-[#F34BCB]">
                          ₹{(r.costPerPacketMillipaise / 1000).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'receivables' && (
            <div className="space-y-6">
              <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                <h2 className="text-sm font-display font-bold mb-3">
                  Customer Outstanding & Receivables Ageing
                </h2>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">Invoice</th>
                      <th className="py-2 pr-3">Customer</th>
                      <th className="py-2 pr-3">Due Date</th>
                      <th className="py-2 pr-3">Age Bucket</th>
                      <th className="py-2 pr-3 text-right">Billed</th>
                      <th className="py-2 pr-3 text-right">Paid</th>
                      <th className="py-2 text-right">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {data.ageingBuckets.map((a) => (
                      <tr key={a.invoiceNumber}>
                        <td className="py-2.5 pr-3 font-mono font-bold">{a.invoiceNumber}</td>
                        <td className="py-2.5 pr-3">{a.customerName}</td>
                        <td className="py-2.5 pr-3">{a.dueDate}</td>
                        <td className="py-2.5 pr-3 font-mono">{a.bucket}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{formatINR(a.totalPaise)}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-emerald-600 dark:text-emerald-400">
                          {formatINR(a.paidPaise)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold">
                          {formatINR(a.outstandingPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                <h2 className="text-sm font-display font-bold mb-3">Payment Collections</h2>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">Receipt</th>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Customer</th>
                      <th className="py-2 pr-3">Invoice</th>
                      <th className="py-2 pr-3">Mode & Ref</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {data.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold">{p.receipt_number}</td>
                        <td className="py-2.5 pr-3">{p.payment_date}</td>
                        <td className="py-2.5 pr-3">{p.customer_name}</td>
                        <td className="py-2.5 pr-3 font-mono">{p.invoice_number}</td>
                        <td className="py-2.5 pr-3 font-mono">
                          {p.payment_mode} · {p.reference_no}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {formatINR(p.amount_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <h2 className="text-sm font-display font-bold mb-3">Immutable Audit Trail</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">ID</th>
                      <th className="py-2 pr-3">Actor</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Entity</th>
                      <th className="py-2">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {data.auditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2 pr-3 font-mono">#{l.id}</td>
                        <td className="py-2 pr-3">
                          {l.username} ({l.user_role})
                        </td>
                        <td className="py-2 pr-3 font-mono font-semibold">{l.action}</td>
                        <td className="py-2 pr-3 font-mono">
                          {l.entity} #{l.entity_id}
                        </td>
                        <td className="py-2 font-mono text-[#5C4E7A] dark:text-[#B6A9D9]">
                          {l.created_at}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
