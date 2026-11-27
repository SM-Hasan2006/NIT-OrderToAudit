import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardList,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { calculateGstBreakdown, formatINR } from '../shared/decimal.ts';
import type { CustomerDto, ProductDto, SalesOrderDto } from '../shared/types.ts';

interface OfflineOrderDraft {
  clientOfflineId: string;
  customerId: number;
  customerName: string;
  orderDate: string;
  notes: string;
  items: Array<{ productId: number; productName: string; qtyPackets: number; unitPricePaise: number }>;
  totalPaise: number;
}

const OFFLINE_QUEUE_KEY = 'nexora-offline-orders-v1';

export function SalesmanMobilePage() {
  const { apiFetch, user } = useAuth();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'new' | 'orders' | 'customers'>('new');
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [orders, setOrders] = useState<SalesOrderDto[]>([]);
  const [factoryState, setFactoryState] = useState('Tamil Nadu');
  const [loading, setLoading] = useState(true);

  // Order Builder State
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [cart, setCart] = useState<Record<number, number>>({});
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Offline / Weak Network Queue
  const [offlineMode, setOfflineMode] = useState(!navigator.onLine);
  const [offlineQueue, setOfflineQueue] = useState<OfflineOrderDraft[]>(() => {
    try {
      const saved = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return saved ? (JSON.parse(saved) as OfflineOrderDraft[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
    } catch {
      // ignore storage errors
    }
  }, [offlineQueue]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [master, orderList] = await Promise.all([
        apiFetch<{
          settings: Record<string, string>;
          customers: CustomerDto[];
          products: ProductDto[];
        }>('/api/master/overview'),
        apiFetch<SalesOrderDto[]>('/api/orders'),
      ]);
      setCustomers(master.customers);
      setProducts(master.products);
      setFactoryState(master.settings.factory_state || 'Tamil Nadu');
      setOrders(orderList);

      // Default select assigned customer for Salesman A or B
      if (!selectedCustomerId && master.customers.length > 0) {
        const assigned = master.customers.find((c) => c.assignedSalesmanId === user?.id);
        setSelectedCustomerId(assigned?.id ?? master.customers[0].id);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to fetch catalog');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, pushToast, selectedCustomerId, user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter(
      (p) => p.isActive && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
    );
  }, [products, searchTerm]);

  const cartSummary = useMemo(() => {
    let subtotalPaise = 0;
    let totalTaxPaise = 0;
    const lines: Array<{ product: ProductDto; qty: number; lineTotalPaise: number }> = [];

    for (const p of products) {
      const qty = cart[p.id] ?? 0;
      if (qty > 0) {
        const lineTaxable = p.sellingPricePaise * qty;
        const gst = calculateGstBreakdown(
          lineTaxable,
          p.gstRateBps,
          selectedCustomer?.state || factoryState,
          factoryState
        );
        subtotalPaise += lineTaxable;
        totalTaxPaise += gst.totalTaxPaise;
        lines.push({ product: p, qty, lineTotalPaise: lineTaxable });
      }
    }

    return {
      lines,
      subtotalPaise,
      totalTaxPaise,
      totalPaise: subtotalPaise + totalTaxPaise,
      supplyType:
        selectedCustomer?.state.toLowerCase() === factoryState.toLowerCase()
          ? 'INTRA_STATE (CGST + SGST)'
          : 'INTER_STATE (IGST)',
    };
  }, [cart, products, selectedCustomer, factoryState]);

  const updateCartQty = (productId: number, nextQty: number) => {
    setCart((prev) => {
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: nextQty };
    });
  };

  const handleSubmitOrder = async () => {
    if (!selectedCustomer) {
      pushToast('warning', 'Please select a retailer or distributor first.');
      return;
    }
    if (cartSummary.lines.length === 0) {
      pushToast('warning', 'Add at least one product to the order.');
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const clientOfflineId = `OFF-${user?.id}-${Date.now()}`;

    if (offlineMode) {
      const draft: OfflineOrderDraft = {
        clientOfflineId,
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name,
        orderDate: today,
        notes,
        items: cartSummary.lines.map((l) => ({
          productId: l.product.id,
          productName: l.product.name,
          qtyPackets: l.qty,
          unitPricePaise: l.product.sellingPricePaise,
        })),
        totalPaise: cartSummary.totalPaise,
      };
      setOfflineQueue((prev) => [draft, ...prev]);
      setCart({});
      setNotes('');
      pushToast('warning', 'Saved to offline queue. Tap Sync when network returns.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch<SalesOrderDto>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCustomer.id,
          orderDate: today,
          notes: notes || undefined,
          clientOfflineId,
          items: cartSummary.lines.map((l) => ({
            productId: l.product.id,
            qtyPackets: l.qty,
          })),
        }),
      });
      pushToast('success', `Order ${created.orderNumber} submitted straight to Factory Admin.`);
      setCart({});
      setNotes('');
      setTab('orders');
      await loadData();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Order submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncOfflineQueue = async () => {
    if (offlineQueue.length === 0) return;
    if (offlineMode) {
      pushToast('warning', 'Disable Offline Simulation mode to sync queued orders.');
      return;
    }
    setSubmitting(true);
    let syncedCount = 0;
    const remaining: OfflineOrderDraft[] = [];
    for (const draft of offlineQueue) {
      try {
        await apiFetch('/api/orders', {
          method: 'POST',
          body: JSON.stringify({
            customerId: draft.customerId,
            orderDate: draft.orderDate,
            notes: draft.notes || undefined,
            clientOfflineId: draft.clientOfflineId,
            items: draft.items.map((i) => ({ productId: i.productId, qtyPackets: i.qtyPackets })),
          }),
        });
        syncedCount += 1;
      } catch {
        remaining.push(draft);
      }
    }
    setOfflineQueue(remaining);
    setSubmitting(false);
    if (syncedCount > 0) {
      pushToast('success', `Synced ${syncedCount} offline order(s) to factory server.`);
      await loadData();
    }
  };

  // Customer-wise sales aggregation for Salesman
  const customerSalesSummary = useMemo(() => {
    const map = new Map<
      number,
      { name: string; state: string; ordersCount: number; totalPaise: number }
    >();
    for (const ord of orders) {
      const prev = map.get(ord.customerId) ?? {
        name: ord.customerName,
        state: ord.customerState,
        ordersCount: 0,
        totalPaise: 0,
      };
      prev.ordersCount += 1;
      prev.totalPaise += ord.totalPaise;
      map.set(ord.customerId, prev);
    }
    return Array.from(map.values());
  }, [orders]);

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Network & Offline Queue Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/20 bg-white dark:bg-[#1A122E]">
        <div className="flex items-center gap-2.5 text-xs">
          {offlineMode ? (
            <WifiOff className="w-4 h-4 text-amber-500" />
          ) : (
            <Wifi className="w-4 h-4 text-emerald-500" />
          )}
          <span className="font-semibold">
            {offlineMode ? 'Offline Capture Active (Weak Network)' : 'Online · Direct Factory Sync'}
          </span>
          {offlineQueue.length > 0 && (
            <span className="font-mono text-amber-600 dark:text-amber-300">
              · {offlineQueue.length} queued
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOfflineMode((v) => !v)}
            className="px-3 py-1.5 min-h-[40px] text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 cursor-pointer"
          >
            {offlineMode ? 'Go Online' : 'Simulate Offline'}
          </button>
          {offlineQueue.length > 0 && !offlineMode && (
            <button
              type="button"
              onClick={handleSyncOfflineQueue}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] text-xs font-semibold rounded-lg bg-[#6D54E8] text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync ({offlineQueue.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Desktop Segmented Navigation */}
      <div className="hidden lg:flex items-center gap-2 p-1 rounded-xl bg-white dark:bg-[#1A122E] border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 w-fit">
        <button
          type="button"
          onClick={() => setTab('new')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
            tab === 'new'
              ? 'bg-[#D629AC] dark:bg-[#F34BCB] text-white'
              : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
          }`}
        >
          1. Quick Order Entry
        </button>
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
            tab === 'orders'
              ? 'bg-[#D629AC] dark:bg-[#F34BCB] text-white'
              : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
          }`}
        >
          2. My Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('customers')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
            tab === 'customers'
              ? 'bg-[#D629AC] dark:bg-[#F34BCB] text-white'
              : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
          }`}
        >
          3. Customer-Wise Sales
        </button>
      </div>

      {/* TAB 1: New Order */}
      {tab === 'new' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Customer & Product Picker */}
          <div className="lg:col-span-7 space-y-5">
            <div className="p-5 rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <h2 className="text-sm font-display font-bold">Step 1 · Select Customer</h2>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {customers.map((c) => {
                  const active = c.id === selectedCustomerId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCustomerId(c.id)}
                      className={`text-left p-3.5 min-h-[48px] rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#D629AC] dark:border-[#F34BCB] bg-[#D629AC]/8 dark:bg-[#F34BCB]/12'
                          : 'border-[#2C1747]/12 dark:border-[#9D8CFF]/20 hover:border-[#6D54E8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold truncate">{c.name}</span>
                        {active && <Check className="w-4 h-4 text-[#D629AC] dark:text-[#F34BCB] shrink-0" />}
                      </div>
                      <p className="mt-1 text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                        {c.customerType} · {c.state}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-sm font-display font-bold">Step 2 · Add Products & Qty</h2>
                <div className="relative w-full sm:w-56">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#5C4E7A] dark:text-[#B6A9D9]" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search snack or SKU..."
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-[#F8F7FC] dark:bg-[#100D1D]"
                  />
                </div>
              </div>

              {loading ? (
                <p className="py-6 text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">Loading products...</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {filteredProducts.map((p) => {
                    const qty = cart[p.id] ?? 0;
                    return (
                      <div
                        key={p.id}
                        className="p-4 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-[#F8F7FC] dark:bg-[#100D1D]/70 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-bold">{p.name}</p>
                            <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] tabular-nums">
                              {formatINR(p.sellingPricePaise)} / pkt + {(p.gstRateBps / 100).toFixed(0)}% GST · Stock: {p.currentQtyPackets} pkts
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateCartQty(p.id, qty - 10)}
                              className="w-11 h-11 rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 flex items-center justify-center hover:bg-[#F1EEF9] dark:hover:bg-[#2C1747] cursor-pointer"
                              aria-label={`Decrease ${p.name}`}
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              value={qty || ''}
                              onChange={(e) => updateCartQty(p.id, Math.max(0, Number(e.target.value) || 0))}
                              placeholder="0"
                              className="w-16 h-11 text-center font-mono font-bold text-sm rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#1A122E]"
                            />
                            <button
                              type="button"
                              onClick={() => updateCartQty(p.id, qty + 10)}
                              className="w-11 h-11 rounded-xl bg-[#6D54E8]/15 dark:bg-[#9D8CFF]/20 text-[#6D54E8] dark:text-[#9D8CFF] flex items-center justify-center cursor-pointer"
                              aria-label={`Increase ${p.name}`}
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Quick tap presets for <1 minute field entry */}
                        <div className="flex flex-wrap gap-2">
                          {[50, 100, 120, 150, 200].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => updateCartQty(p.id, preset)}
                              className={`px-3 min-h-[36px] text-xs font-mono font-semibold rounded-lg border cursor-pointer ${
                                qty === preset
                                  ? 'border-[#D629AC] dark:border-[#F34BCB] bg-[#D629AC]/15 text-[#D629AC] dark:text-[#F34BCB]'
                                  : 'border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]'
                              }`}
                            >
                              {preset} pkts
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Order Summary & Submit */}
          <div className="lg:col-span-5 p-5 rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/20 bg-white dark:bg-[#1A122E] space-y-4">
            <h2 className="text-sm font-display font-bold">Step 3 · Review & Submit</h2>
            {selectedCustomer && (
              <div className="p-3 rounded-xl bg-[#F8F7FC] dark:bg-[#2C1747]/35 text-xs">
                <p className="font-bold">{selectedCustomer.name}</p>
                <p className="text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5">
                  Place of Supply: {selectedCustomer.state} · {cartSummary.supplyType}
                </p>
              </div>
            )}

            {cartSummary.lines.length === 0 ? (
              <p className="py-6 text-xs text-center text-[#5C4E7A] dark:text-[#B6A9D9]">
                Tap quick quantity presets on any product to build your order.
              </p>
            ) : (
              <div className="space-y-2.5 text-sm">
                {cartSummary.lines.map((l) => (
                  <div key={l.product.id} className="flex items-center justify-between">
                    <span>
                      {l.product.name} × <strong className="font-mono">{l.qty}</strong>
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      {formatINR(l.lineTotalPaise)}
                    </span>
                  </div>
                ))}

                <div className="pt-3 border-t border-[#2C1747]/10 dark:border-[#9D8CFF]/15 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#5C4E7A] dark:text-[#B6A9D9]">
                    <span>Taxable Subtotal</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(cartSummary.subtotalPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#5C4E7A] dark:text-[#B6A9D9]">
                    <span>Estimated GST (5%)</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(cartSummary.totalTaxPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between text-base font-display font-bold pt-1">
                    <span>Order Total</span>
                    <span className="font-mono tabular-nums text-[#D629AC] dark:text-[#F34BCB]">
                      {formatINR(cartSummary.totalPaise)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Delivery / Scheme Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional note for factory admin..."
                className="w-full px-3 py-2.5 text-xs rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-[#F8F7FC] dark:bg-[#100D1D]"
              />
            </div>

            <button
              type="button"
              disabled={submitting || cartSummary.lines.length === 0}
              onClick={handleSubmitOrder}
              className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#D629AC] dark:bg-[#F34BCB] hover:bg-[#B81F93] dark:hover:bg-[#E035B6] text-white text-sm font-bold disabled:opacity-50 transition-colors cursor-pointer"
            >
              {submitting
                ? 'Submitting...'
                : offlineMode
                ? 'Save Order Offline'
                : 'Submit Order to Factory'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: My Orders */}
      {tab === 'orders' && (
        <div className="space-y-3">
          {offlineQueue.length > 0 && (
            <div className="p-4 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs">
              <p className="font-bold text-amber-700 dark:text-amber-300">
                Pending Offline Queue ({offlineQueue.length})
              </p>
              {offlineQueue.map((q) => (
                <p key={q.clientOfflineId} className="mt-1">
                  {q.customerName} · {formatINR(q.totalPaise)} (Waiting to sync)
                </p>
              ))}
            </div>
          )}

          {orders.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
              No orders submitted yet. Place your first order from the Quick Order tab.
            </div>
          ) : (
            orders.map((ord) => (
              <div
                key={ord.id}
                className="p-4 rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-bold text-sm">{ord.orderNumber}</span>
                    <StatusBadge status={ord.status} />
                  </div>
                  <p className="mt-1 text-xs font-semibold">{ord.customerName}</p>
                  <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5">
                    {ord.items.map((i) => `${i.productName} × ${i.qtyPackets}`).join(', ')} ·{' '}
                    {ord.orderDate}
                  </p>
                  {ord.hasStockShortage && ord.status === 'SUBMITTED' && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400 font-semibold">
                      Stock warning: short by {ord.totalShortagePackets} pkts at factory
                    </p>
                  )}
                  {ord.rejectionReason && (
                    <p className="mt-1 text-xs text-rose-500">Rejected: {ord.rejectionReason}</p>
                  )}
                </div>
                <div className="sm:text-right">
                  <p className="font-mono font-bold text-base tabular-nums">
                    {formatINR(ord.totalPaise)}
                  </p>
                  {ord.invoiceNumber && (
                    <p className="text-xs font-mono text-[#6D54E8] dark:text-[#9D8CFF]">
                      Inv: {ord.invoiceNumber}
                    </p>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: Customer-Wise Sales */}
      {tab === 'customers' && (
        <div className="p-5 rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <h2 className="text-sm font-display font-bold">My Customer-Wise Sales Summary</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                  <th className="py-2 pr-4">Customer</th>
                  <th className="py-2 pr-4">State</th>
                  <th className="py-2 pr-4 text-right">Orders</th>
                  <th className="py-2 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                {customerSalesSummary.map((row) => (
                  <tr key={row.name}>
                    <td className="py-3 pr-4 font-semibold">{row.name}</td>
                    <td className="py-3 pr-4">{row.state}</td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums">{row.ordersCount}</td>
                    <td className="py-3 text-right font-mono font-bold tabular-nums">
                      {formatINR(row.totalPaise)}
                    </td>
                  </tr>
                ))}
                {customerSalesSummary.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-[#5C4E7A] dark:text-[#B6A9D9]">
                      No customer orders recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics, <= 15% height) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-[#161026]/95 backdrop-blur-md border-t border-[#2C1747]/12 dark:border-[#9D8CFF]/20 grid grid-cols-3 items-center">
        <button
          type="button"
          onClick={() => setTab('new')}
          className={`flex flex-col items-center justify-center h-full gap-1 ${
            tab === 'new'
              ? 'text-[#D629AC] dark:text-[#F34BCB]'
              : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
          }`}
        >
          <ShoppingBag className="w-5 h-5" />
          <span className="text-[11px] font-semibold">New Order</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`flex flex-col items-center justify-center h-full gap-1 ${
            tab === 'orders'
              ? 'text-[#D629AC] dark:text-[#F34BCB]'
              : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
          }`}
        >
          <ClipboardList className="w-5 h-5" />
          <span className="text-[11px] font-semibold">Orders ({orders.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('customers')}
          className={`flex flex-col items-center justify-center h-full gap-1 ${
            tab === 'customers'
              ? 'text-[#D629AC] dark:text-[#F34BCB]'
              : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="text-[11px] font-semibold">Customers</span>
        </button>
      </nav>
    </div>
  );
}
