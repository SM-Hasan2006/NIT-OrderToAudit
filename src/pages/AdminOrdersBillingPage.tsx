import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CreditCard,
  Download,
  FileText,
  MessageCircle,
  Plus,
  Truck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { downloadGstInvoicePdf } from '../utils/exportUtils.ts';
import { formatINR } from '../shared/decimal.ts';
import type { CustomerDto, InvoiceDto, ProductDto, SalesOrderDto } from '../shared/types.ts';

export function AdminOrdersBillingPage() {
  const { apiFetch } = useAuth();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'orders' | 'invoices' | 'payments' | 'masters'>('orders');
  const [orders, setOrders] = useState<SalesOrderDto[]>([]);
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  // Inline Edit Qty for Submitted Order
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [editQtyMap, setEditQtyMap] = useState<Record<number, number>>({});
  const [editPriceMap, setEditPriceMap] = useState<Record<number, number>>({});

  // Dialog States
  const [rejectTarget, setRejectTarget] = useState<SalesOrderDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [cancelTarget, setCancelTarget] = useState<InvoiceDto | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const [dispatchTarget, setDispatchTarget] = useState<InvoiceDto | null>(null);
  const [dispatchVehicle, setDispatchVehicle] = useState('TN-45-BZ-2091');

  const [paymentTarget, setPaymentTarget] = useState<InvoiceDto | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'UPI' | 'NEFT' | 'RTGS' | 'CHEQUE' | 'CASH'>('UPI');
  const [payRef, setPayRef] = useState('');

  // Quick Add Customer / Product
  const [newCustName, setNewCustName] = useState('');
  const [newCustState, setNewCustState] = useState('Tamil Nadu');
  const [newCustType, setNewCustType] = useState<'RETAILER' | 'DISTRIBUTOR'>('RETAILER');
  const [newCustGstin, setNewCustGstin] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ordList, invList, master] = await Promise.all([
        apiFetch<SalesOrderDto[]>('/api/orders'),
        apiFetch<InvoiceDto[]>('/api/invoices'),
        apiFetch<{
          settings: Record<string, string>;
          customers: CustomerDto[];
          products: ProductDto[];
        }>('/api/master/overview'),
      ]);
      setOrders(ordList);
      setInvoices(invList);
      setCustomers(master.customers);
      setProducts(master.products);
      setSettings(master.settings);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load orders and billing');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const startEditOrder = (ord: SalesOrderDto) => {
    setEditingOrderId(ord.id);
    const q: Record<number, number> = {};
    const p: Record<number, number> = {};
    for (const item of ord.items) {
      q[item.productId] = item.qtyPackets;
      p[item.productId] = item.unitPricePaise / 100;
    }
    setEditQtyMap(q);
    setEditPriceMap(p);
  };

  const handleApproveOrder = async (ord: SalesOrderDto) => {
    try {
      const body =
        editingOrderId === ord.id
          ? {
              items: ord.items.map((item) => ({
                productId: item.productId,
                qtyPackets: editQtyMap[item.productId] ?? item.qtyPackets,
                unitPricePaise: Math.round((editPriceMap[item.productId] ?? item.unitPricePaise / 100) * 100),
              })),
            }
          : {};
      await apiFetch(`/api/orders/${ord.id}/approve`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      pushToast('success', `Order ${ord.orderNumber} approved.`);
      setEditingOrderId(null);
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Order approval failed');
    }
  };

  const handleRejectOrder = async () => {
    if (!rejectTarget) return;
    try {
      await apiFetch(`/api/orders/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason }),
      });
      pushToast('warning', `Order ${rejectTarget.orderNumber} rejected.`);
      setRejectTarget(null);
      setRejectReason('');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Rejection failed');
    }
  };

  const handleGenerateInvoice = async (ord: SalesOrderDto) => {
    try {
      const inv = await apiFetch<InvoiceDto>(`/api/orders/${ord.id}/invoice`, {
        method: 'POST',
        body: JSON.stringify({ invoiceDate: new Date().toISOString().slice(0, 10) }),
      });
      pushToast('success', `Generated GST Invoice ${inv.invoiceNumber}.`);
      setTab('invoices');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to generate invoice');
    }
  };

  const handleRecordDispatch = async () => {
    if (!dispatchTarget) return;
    try {
      const res = await apiFetch<{ dispatchNumber: string }>(`/api/invoices/${dispatchTarget.id}/dispatch`, {
        method: 'POST',
        body: JSON.stringify({
          dispatchDate: new Date().toISOString().slice(0, 10),
          vehicleNo: dispatchVehicle,
        }),
      });
      pushToast('success', `Dispatched via ${res.dispatchNumber}. Finished goods stock reduced.`);
      setDispatchTarget(null);
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Dispatch failed');
    }
  };

  const handleCancelInvoice = async () => {
    if (!cancelTarget) return;
    try {
      const res = await apiFetch<{ creditNoteNumber: string }>(`/api/invoices/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      });
      pushToast('warning', `Invoice cancelled with Credit Note ${res.creditNoteNumber}.`);
      setCancelTarget(null);
      setCancelReason('');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Cancellation failed');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    try {
      const res = await apiFetch<{ receiptNumber: string }>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: paymentTarget.id,
          paymentDate: new Date().toISOString().slice(0, 10),
          amountRupees: Number(payAmount),
          paymentMode: payMode,
          referenceNo: payRef || `TXN-${Date.now().toString().slice(-6)}`,
        }),
      });
      pushToast('success', `Recorded payment ${res.receiptNumber}.`);
      setPaymentTarget(null);
      setPayAmount('');
      setPayRef('');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Payment failed');
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          code: `CUST-${Date.now().toString().slice(-4)}`,
          name: newCustName,
          customerType: newCustType,
          gstin: newCustGstin,
          state: newCustState,
          billingAddress: `${newCustName}, ${newCustState}`,
          phone: newCustPhone || '+91 98421 00000',
          creditLimitRupees: 50000,
          paymentTerms: 'Net 15',
        }),
      });
      pushToast('success', `Added customer ${newCustName}.`);
      setNewCustName('');
      setNewCustGstin('');
      setNewCustPhone('');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to create customer');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">
            Order Desk, GST Invoicing & Payments
          </h1>
          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-1">
            Verify stock before approval, post FY-numbered GST invoices, dispatch goods, and
            reconcile receivables
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          {[
            { id: 'orders', label: `Orders (${orders.length})` },
            { id: 'invoices', label: `GST Invoices (${invoices.length})` },
            { id: 'payments', label: 'Payments & Dues' },
            { id: 'masters', label: 'Customers & SKUs' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                tab === t.id
                  ? 'bg-[#D629AC] dark:bg-[#F34BCB] text-white'
                  : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="h-48 rounded-xl bg-white/60 dark:bg-[#1A122E] animate-pulse" />
      ) : (
        <>
          {/* TAB 1: ORDERS */}
          {tab === 'orders' && (
            <div className="space-y-4">
              {orders.length === 0 ? (
                <div className="p-10 text-center rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                  No sales orders submitted yet.
                </div>
              ) : (
                orders.map((ord) => {
                  const isEditing = editingOrderId === ord.id;
                  return (
                    <div
                      key={ord.id}
                      className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-mono font-bold text-base">{ord.orderNumber}</span>
                            <StatusBadge status={ord.status} />
                            <span className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                              {ord.orderDate} · {ord.salesmanName}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold">
                            {ord.customerName} ({ord.customerType}) · Place of Supply:{' '}
                            <span className="text-[#6D54E8] dark:text-[#9D8CFF]">
                              {ord.customerState}
                            </span>
                          </p>
                          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5">
                            GST Rule:{' '}
                            {ord.supplyType === 'INTRA_STATE'
                              ? `Intra-State (2.5% CGST ${formatINR(ord.cgstPreviewPaise)} + 2.5% SGST ${formatINR(ord.sgstPreviewPaise)})`
                              : `Inter-State (5% IGST ${formatINR(ord.igstPreviewPaise)} applies when invoiced)`}
                          </p>
                        </div>

                        <div className="md:text-right">
                          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">Order Total</p>
                          <p className="text-xl font-display font-bold font-mono tabular-nums">
                            {formatINR(ord.totalPaise)}
                          </p>
                        </div>
                      </div>

                      {/* Stock Shortage Warning Banner */}
                      {ord.hasStockShortage && (ord.status === 'SUBMITTED' || ord.status === 'APPROVED') && (
                        <div className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                          <div>
                            <p className="font-bold">
                              Insufficient Finished-Goods Stock — Shortage of {ord.totalShortagePackets}{' '}
                              packets
                            </p>
                            <p className="mt-0.5">
                              Cannot approve or invoice full order until stock is produced or
                              quantity is reduced. {ord.supplyType === 'INTER_STATE' ? `Note: Interstate IGST (${formatINR(ord.igstPreviewPaise)}) applies if invoiced.` : ''}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Order Line Items */}
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/15 text-[#5C4E7A] dark:text-[#B6A9D9]">
                              <th className="py-2 pr-4">Product</th>
                              <th className="py-2 pr-4 text-right">Ordered Qty</th>
                              <th className="py-2 pr-4 text-right">Available FG Stock</th>
                              <th className="py-2 pr-4 text-right">Rate (Pre-Tax)</th>
                              <th className="py-2 text-right">Taxable Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/10">
                            {ord.items.map((item) => (
                              <tr key={item.id}>
                                <td className="py-2.5 pr-4 font-semibold">
                                  {item.productName}{' '}
                                  <span className="font-mono text-[11px] text-[#5C4E7A] dark:text-[#B6A9D9]">
                                    ({item.sku})
                                  </span>
                                </td>
                                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      min={1}
                                      value={editQtyMap[item.productId] ?? item.qtyPackets}
                                      onChange={(e) =>
                                        setEditQtyMap((prev) => ({
                                          ...prev,
                                          [item.productId]: Number(e.target.value) || 1,
                                        }))
                                      }
                                      className="w-20 px-2 py-1 text-right rounded border border-[#9D8CFF]/40 bg-transparent"
                                    />
                                  ) : (
                                    `${item.qtyPackets} pkts`
                                  )}
                                </td>
                                <td
                                  className={`py-2.5 pr-4 text-right font-mono tabular-nums font-semibold ${
                                    item.shortagePackets > 0
                                      ? 'text-rose-500'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {item.availableStockPackets} pkts
                                  {item.shortagePackets > 0 && ` (-${item.shortagePackets})`}
                                </td>
                                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      step="0.5"
                                      min={1}
                                      value={editPriceMap[item.productId] ?? item.unitPricePaise / 100}
                                      onChange={(e) =>
                                        setEditPriceMap((prev) => ({
                                          ...prev,
                                          [item.productId]: Number(e.target.value) || 1,
                                        }))
                                      }
                                      className="w-20 px-2 py-1 text-right rounded border border-[#9D8CFF]/40 bg-transparent"
                                    />
                                  ) : (
                                    formatINR(item.unitPricePaise)
                                  )}
                                </td>
                                <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                                  {formatINR(item.lineTotalPaise)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                        {ord.status === 'SUBMITTED' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                isEditing ? setEditingOrderId(null) : startEditOrder(ord)
                              }
                              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 cursor-pointer"
                            >
                              {isEditing ? 'Cancel Edit' : 'Edit Qty / Price'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectTarget(ord)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApproveOrder(ord)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#6D54E8] hover:bg-[#5B42D6] text-white cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{isEditing ? 'Save & Approve' : 'Approve Order'}</span>
                            </button>
                          </>
                        )}

                        {ord.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => handleGenerateInvoice(ord)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#D629AC] dark:bg-[#F34BCB] hover:bg-[#B81F93] text-white cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Generate GST Invoice</span>
                          </button>
                        )}

                        {ord.invoiceNumber && (
                          <button
                            type="button"
                            onClick={() => setTab('invoices')}
                            className="text-xs font-mono font-semibold text-[#6D54E8] dark:text-[#9D8CFF] hover:underline cursor-pointer"
                          >
                            View Invoice {ord.invoiceNumber} →
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 2: INVOICES & DISPATCH */}
          {tab === 'invoices' && (
            <div className="space-y-4">
              {invoices.length === 0 ? (
                <div className="p-10 text-center rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                  No GST invoices posted yet. Approve a sales order to generate an invoice.
                </div>
              ) : (
                invoices.map((inv) => {
                  const whatsappText = encodeURIComponent(
                    `Tax Invoice ${inv.invoiceNumber} from ${settings.factory_name || 'Kaveri Heritage Foods'}: Taxable ${formatINR(
                      inv.taxablePaise
                    )}, Total ${formatINR(inv.totalPaise)}, Balance Due ${formatINR(
                      inv.outstandingPaise
                    )}.`
                  );
                  const fullyDispatched = inv.dispatchedQtyPackets >= inv.orderedQtyPackets;
                  return (
                    <div
                      key={inv.id}
                      className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-mono font-bold text-base">
                              {inv.invoiceNumber}
                            </span>
                            <StatusBadge status={inv.status} />
                            <StatusBadge
                              status={fullyDispatched ? 'DISPATCHED' : 'INVOICED'}
                            />
                            <span className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                              FY {inv.financialYear} · Date {inv.invoiceDate}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold">
                            {inv.customerName} · Place of Supply: {inv.placeOfSupply} (
                            {inv.supplyType === 'INTRA_STATE' ? 'CGST + SGST' : 'IGST'})
                          </p>
                          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5 tabular-nums">
                            Dispatched: {inv.dispatchedQtyPackets} / {inv.orderedQtyPackets} pkts ·
                            Paid: {formatINR(inv.paidPaise)} · Outstanding:{' '}
                            <strong className="text-[#1A1033] dark:text-white">
                              {formatINR(inv.outstandingPaise)}
                            </strong>
                          </p>
                        </div>

                        <div className="md:text-right font-mono tabular-nums">
                          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                            Taxable {formatINR(inv.taxablePaise)} + Tax{' '}
                            {formatINR(inv.cgstPaise + inv.sgstPaise + inv.igstPaise)}
                          </p>
                          <p className="text-xl font-bold text-[#D629AC] dark:text-[#F34BCB]">
                            {formatINR(inv.totalPaise)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#2C1747]/10 dark:border-[#9D8CFF]/12">
                        <button
                          type="button"
                          onClick={() => downloadGstInvoicePdf(inv, settings)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 hover:border-[#6D54E8] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Tax Invoice PDF</span>
                        </button>

                        <a
                          href={`https://wa.me/?text=${whatsappText}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Share WhatsApp</span>
                        </a>

                        {inv.status === 'POSTED' && !fullyDispatched && (
                          <button
                            type="button"
                            onClick={() => setDispatchTarget(inv)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#6D54E8] hover:bg-[#5B42D6] text-white cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Record Dispatch</span>
                          </button>
                        )}

                        {inv.status === 'POSTED' && inv.outstandingPaise > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentTarget(inv);
                              setPayAmount(String(inv.outstandingPaise / 100));
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#D629AC] dark:bg-[#F34BCB] hover:bg-[#B81F93] text-white cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Record Payment</span>
                          </button>
                        )}

                        {inv.status === 'POSTED' && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(inv)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Cancel via Credit Note</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: PAYMENTS & RECEIVABLES */}
          {tab === 'payments' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <h2 className="text-sm font-display font-bold">Invoice Receivables & Collections</h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-4">Invoice</th>
                      <th className="py-2 pr-4">Customer</th>
                      <th className="py-2 pr-4 text-right">Invoice Total</th>
                      <th className="py-2 pr-4 text-right">Paid</th>
                      <th className="py-2 pr-4 text-right">Outstanding</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-3 pr-4 font-mono font-bold">{inv.invoiceNumber}</td>
                        <td className="py-3 pr-4">{inv.customerName}</td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums">
                          {formatINR(inv.totalPaise)}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatINR(inv.paidPaise)}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums font-bold">
                          {formatINR(inv.outstandingPaise)}
                        </td>
                        <td className="py-3 text-right">
                          {inv.status === 'POSTED' && inv.outstandingPaise > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentTarget(inv);
                                setPayAmount(String(inv.outstandingPaise / 100));
                              }}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#D629AC] dark:bg-[#F34BCB] text-white cursor-pointer"
                            >
                              Collect
                            </button>
                          ) : (
                            <span className="text-[#5C4E7A] dark:text-[#B6A9D9]">
                              {inv.status === 'CANCELLED' ? 'Cancelled' : 'Settled'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: CUSTOMERS & PRODUCTS MASTER */}
          {tab === 'masters' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4">
                <h2 className="text-sm font-display font-bold">Customers ({customers.length})</h2>
                <div className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12 text-xs">
                  {customers.map((c) => (
                    <div key={c.id} className="py-2.5 flex justify-between gap-3">
                      <div>
                        <p className="font-bold">{c.name}</p>
                        <p className="text-[#5C4E7A] dark:text-[#B6A9D9]">
                          {c.customerType} · {c.state} · GSTIN: {c.gstin || 'Unregistered'}
                        </p>
                      </div>
                      <span className="font-mono text-[#5C4E7A] dark:text-[#B6A9D9]">{c.paymentTerms}</span>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleCreateCustomer}
                  className="pt-4 border-t border-[#2C1747]/10 dark:border-[#9D8CFF]/15 space-y-3"
                >
                  <p className="text-xs font-bold flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" /> Add Customer
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={newCustName}
                      onChange={(e) => setNewCustName(e.target.value)}
                      placeholder="Business name"
                      className="px-3 py-2 text-xs rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                    <select
                      value={newCustType}
                      onChange={(e) => setNewCustType(e.target.value as 'RETAILER' | 'DISTRIBUTOR')}
                      className="px-3 py-2 text-xs rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
                    >
                      <option value="RETAILER">RETAILER</option>
                      <option value="DISTRIBUTOR">DISTRIBUTOR</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={newCustState}
                      onChange={(e) => setNewCustState(e.target.value)}
                      placeholder="State (e.g. Tamil Nadu)"
                      className="px-3 py-2 text-xs rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                    <input
                      type="text"
                      value={newCustGstin}
                      onChange={(e) => setNewCustGstin(e.target.value)}
                      placeholder="GSTIN (optional)"
                      className="px-3 py-2 text-xs rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#6D54E8] text-white cursor-pointer"
                  >
                    Save Customer
                  </button>
                </form>
              </div>

              <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4">
                <h2 className="text-sm font-display font-bold">Finished Products ({products.length})</h2>
                <div className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12 text-xs">
                  {products.map((p) => (
                    <div key={p.id} className="py-2.5 flex justify-between gap-3">
                      <div>
                        <p className="font-bold">
                          {p.name} <span className="font-mono text-[#5C4E7A]">({p.sku})</span>
                        </p>
                        <p className="text-[#5C4E7A] dark:text-[#B6A9D9]">
                          HSN {p.hsnCode} · GST {(p.gstRateBps / 100).toFixed(0)}% ·{' '}
                          {p.packetsPerCarton} pkts/carton
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="font-bold">{formatINR(p.sellingPricePaise)}</p>
                        <p className="text-[#5C4E7A] dark:text-[#B6A9D9]">
                          Stock: {p.currentQtyPackets} pkts
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Reject Order Dialog */}
      <ConfirmDialog
        open={!!rejectTarget}
        title={`Reject Order ${rejectTarget?.orderNumber ?? ''}`}
        description="Provide a clear reason for rejecting this salesman order."
        confirmLabel="Confirm Rejection"
        danger
        onConfirm={handleRejectOrder}
        onCancel={() => setRejectTarget(null)}
      >
        <input
          type="text"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="Reason for rejection..."
          className="w-full px-3 py-2 text-xs rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
        />
      </ConfirmDialog>

      {/* Dispatch Dialog */}
      <ConfirmDialog
        open={!!dispatchTarget}
        title={`Dispatch Invoice ${dispatchTarget?.invoiceNumber ?? ''}`}
        description={`Confirm physical dispatch of ${dispatchTarget?.orderedQtyPackets ?? 0} packets. Finished-goods inventory will be deducted immediately.`}
        confirmLabel="Confirm Dispatch"
        onConfirm={handleRecordDispatch}
        onCancel={() => setDispatchTarget(null)}
      >
        <div>
          <label className="block text-xs font-semibold mb-1">Vehicle / Transport Ref</label>
          <input
            type="text"
            value={dispatchVehicle}
            onChange={(e) => setDispatchVehicle(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
          />
        </div>
      </ConfirmDialog>

      {/* Cancel Invoice via Credit Note Dialog */}
      <ConfirmDialog
        open={!!cancelTarget}
        title={`Issue Credit Note & Cancel ${cancelTarget?.invoiceNumber ?? ''}`}
        description="Posted invoices are immutable and cannot be deleted. Cancelling posts an audit-traced Credit Note and returns dispatched stock."
        confirmLabel="Issue Credit Note"
        danger
        onConfirm={handleCancelInvoice}
        onCancel={() => setCancelTarget(null)}
      >
        <input
          type="text"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="Credit note / cancellation reason..."
          className="w-full px-3 py-2 text-xs rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
        />
      </ConfirmDialog>

      {/* Payment Modal */}
      {paymentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-md rounded-2xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#1A122E] p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-display font-bold">
              Record Payment · {paymentTarget.invoiceNumber}
            </h3>
            <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
              Customer: {paymentTarget.customerName} · Max Outstanding:{' '}
              <strong className="font-mono">{formatINR(paymentTarget.outstandingPaise)}</strong>
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Amount (INR ₹)</label>
              <input
                type="number"
                step="0.01"
                min="1"
                max={paymentTarget.outstandingPaise / 100}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Mode</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as typeof payMode)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
                >
                  <option value="UPI">UPI</option>
                  <option value="NEFT">NEFT</option>
                  <option value="RTGS">RTGS</option>
                  <option value="CHEQUE">CHEQUE</option>
                  <option value="CASH">CASH</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Reference No.</label>
                <input
                  type="text"
                  required
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="UTR / UPI Ref"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#D629AC] dark:bg-[#F34BCB] text-white cursor-pointer"
              >
                Save Payment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
