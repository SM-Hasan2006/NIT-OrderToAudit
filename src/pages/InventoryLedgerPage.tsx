import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { formatQty } from '../shared/decimal.ts';
import type { MaterialDto, ProductDto } from '../shared/types.ts';

interface StockLedgerRow {
  id: number;
  item_type: 'MATERIAL' | 'PRODUCT';
  item_id: number;
  item_name: string;
  movement_type: string;
  qty_delta_milli: number;
  unit: string;
  unit_cost_millipaise: number;
  reference_doc: string;
  batch_no: string | null;
  expiry_date: string | null;
  reason: string | null;
  user_name: string;
  created_at: string;
}

interface ReconRow {
  itemType: 'MATERIAL' | 'PRODUCT';
  itemId: number;
  unit: string;
  balanceQtyMilli: number;
  ledgerSumMilli: number;
  isReconciled: boolean;
}

export function InventoryLedgerPage() {
  const { apiFetch, user } = useAuth();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'raw' | 'packaging' | 'finished' | 'ledger' | 'reconcile'>('raw');
  const [materials, setMaterials] = useState<MaterialDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [ledger, setLedger] = useState<StockLedgerRow[]>([]);
  const [recon, setRecon] = useState<ReconRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Adjustment modal
  const [showAdj, setShowAdj] = useState(false);
  const [adjType, setAdjType] = useState<'MATERIAL' | 'PRODUCT'>('MATERIAL');
  const [adjItemId, setAdjItemId] = useState<number>(0);
  const [adjMovement, setAdjMovement] = useState<'STOCK_ADJUSTMENT' | 'DAMAGE' | 'SCRAP'>('STOCK_ADJUSTMENT');
  const [adjDelta, setAdjDelta] = useState<string>('');
  const [adjReason, setAdjReason] = useState<string>('');

  const canAdjust = user?.role === 'ADMIN' || user?.role === 'PRODUCTION' || user?.role === 'OWNER';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [master, ledgerRows, reconRows] = await Promise.all([
        apiFetch<{ materials: MaterialDto[]; products: ProductDto[] }>('/api/master/overview'),
        apiFetch<StockLedgerRow[]>('/api/stock-ledger'),
        apiFetch<ReconRow[]>('/api/inventory/reconcile'),
      ]);
      setMaterials(master.materials);
      setProducts(master.products);
      setLedger(ledgerRows);
      setRecon(reconRows);
      if (!adjItemId && master.materials.length > 0) {
        setAdjItemId(master.materials[0].id);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, [adjItemId, apiFetch, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ referenceDoc: string }>('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          itemType: adjType,
          itemId: adjItemId,
          movementType: adjMovement,
          qtyDelta: Number(adjDelta),
          reason: adjReason,
        }),
      });
      pushToast('success', `Stock adjustment posted (${res.referenceDoc}).`);
      setShowAdj(false);
      setAdjDelta('');
      setAdjReason('');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Adjustment failed');
    }
  };

  const rawMaterials = materials.filter((m) => m.category === 'RAW_MATERIAL');
  const pkgMaterials = materials.filter((m) => m.category === 'PACKAGING');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">
            Inventory & Immutable Stock Ledger
          </h1>
          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-1">
            Every stock balance is derived and reconciled against immutable ledger movements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAdjust && (
            <button
              type="button"
              onClick={() => setShowAdj(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 hover:border-[#D629AC] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Log Adjustment</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] w-fit">
        {[
          { id: 'raw', label: `Raw Materials (${rawMaterials.length})` },
          { id: 'packaging', label: `Packaging (${pkgMaterials.length})` },
          { id: 'finished', label: `Finished Goods (${products.length})` },
          { id: 'ledger', label: `Stock Ledger (${ledger.length})` },
          { id: 'reconcile', label: 'Ledger Reconciliation' },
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

      {loading ? (
        <div className="h-48 rounded-xl bg-white/60 dark:bg-[#1A122E] animate-pulse" />
      ) : (
        <>
          {(tab === 'raw' || tab === 'packaging') && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-4">Code</th>
                      <th className="py-2 pr-4">Material</th>
                      <th className="py-2 pr-4 text-right">Current Stock</th>
                      <th className="py-2 pr-4 text-right">Reorder Level</th>
                      <th className="py-2 pr-4 text-right">Weighted Avg Rate</th>
                      <th className="py-2 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {(tab === 'raw' ? rawMaterials : pkgMaterials).map((m) => (
                      <tr key={m.id}>
                        <td className="py-3 pr-4 font-mono">{m.code}</td>
                        <td className="py-3 pr-4 font-semibold">{m.name}</td>
                        <td className="py-3 pr-4 text-right font-mono font-bold tabular-nums">
                          {formatQty(m.currentQtyMilli, m.unit)}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums">
                          {formatQty(m.reorderLevelMilli, m.unit)}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums">
                          ₹{(m.weightedAvgRateMillipaise / 1000).toFixed(3)} / {m.unit}
                        </td>
                        <td className="py-3 text-right">
                          <StatusBadge status={m.isLowStock ? 'WARNING' : 'NORMAL'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'finished' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-4">SKU</th>
                      <th className="py-2 pr-4">Product</th>
                      <th className="py-2 pr-4">Pack Size</th>
                      <th className="py-2 pr-4 text-right">Carton Config</th>
                      <th className="py-2 text-right">Closing Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {products.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 pr-4 font-mono">{p.sku}</td>
                        <td className="py-3 pr-4 font-semibold">{p.name}</td>
                        <td className="py-3 pr-4">{p.packSizeGrams} g</td>
                        <td className="py-3 pr-4 text-right font-mono">
                          {p.packetsPerCarton} pkts/carton
                        </td>
                        <td className="py-3 text-right font-mono font-bold tabular-nums text-[#D629AC] dark:text-[#F34BCB]">
                          {p.currentQtyPackets} packets
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'ledger' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-3">ID</th>
                      <th className="py-2 pr-3">Item</th>
                      <th className="py-2 pr-3">Movement</th>
                      <th className="py-2 pr-3 text-right">Qty Delta</th>
                      <th className="py-2 pr-3">Source Doc</th>
                      <th className="py-2 pr-3">Batch / Expiry</th>
                      <th className="py-2">Reason & User</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {ledger.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-3 font-mono">#{row.id}</td>
                        <td className="py-2.5 pr-3 font-semibold">{row.item_name}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{row.movement_type}</td>
                        <td
                          className={`py-2.5 pr-3 text-right font-mono font-bold tabular-nums ${
                            row.qty_delta_milli >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500'
                          }`}
                        >
                          {row.qty_delta_milli >= 0 ? '+' : ''}
                          {formatQty(row.qty_delta_milli, row.unit)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[#6D54E8] dark:text-[#9D8CFF]">
                          {row.reference_doc}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[#5C4E7A] dark:text-[#B6A9D9]">
                          {row.batch_no || '-'} {row.expiry_date ? `(${row.expiry_date})` : ''}
                        </td>
                        <td className="py-2.5 text-[#5C4E7A] dark:text-[#B6A9D9]">
                          {row.reason} · <span className="font-semibold">{row.user_name}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'reconcile' && (
            <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {recon.every((r) => r.isReconciled)
                    ? '100% Reconciled: Every balance matches SUM(stock_ledger)'
                    : 'Mismatch detected'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                      <th className="py-2 pr-4">Item Type & ID</th>
                      <th className="py-2 pr-4 text-right">Projected Balance</th>
                      <th className="py-2 pr-4 text-right">SUM(stock_ledger)</th>
                      <th className="py-2 text-right">Reconciled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                    {recon.map((r) => (
                      <tr key={`${r.itemType}-${r.itemId}`}>
                        <td className="py-2.5 pr-4 font-mono">
                          {r.itemType} #{r.itemId}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {formatQty(r.balanceQtyMilli, r.unit)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {formatQty(r.ledgerSumMilli, r.unit)}
                        </td>
                        <td className="py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                          {r.isReconciled ? 'VERIFIED' : 'MISMATCH'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Adjustment Modal */}
      {showAdj && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <form
            onSubmit={handleAdjust}
            className="w-full max-w-md rounded-2xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#1A122E] p-6 space-y-4 shadow-2xl text-xs"
          >
            <h3 className="text-base font-display font-bold">Authorized Stock Adjustment</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <select
                  value={adjType}
                  onChange={(e) => {
                    const next = e.target.value as 'MATERIAL' | 'PRODUCT';
                    setAdjType(next);
                    setAdjItemId(
                      next === 'MATERIAL' ? materials[0]?.id ?? 0 : products[0]?.id ?? 0
                    );
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
                >
                  <option value="MATERIAL">Material</option>
                  <option value="PRODUCT">Finished Product</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Movement Type</label>
                <select
                  value={adjMovement}
                  onChange={(e) => setAdjMovement(e.target.value as typeof adjMovement)}
                  className="w-full px-3 py-2 rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
                >
                  <option value="STOCK_ADJUSTMENT">STOCK_ADJUSTMENT</option>
                  <option value="DAMAGE">DAMAGE</option>
                  <option value="SCRAP">SCRAP</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Item</label>
              <select
                value={adjItemId}
                onChange={(e) => setAdjItemId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
              >
                {(adjType === 'MATERIAL' ? materials : products).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                Quantity Delta (positive to add, negative to deduct)
              </label>
              <input
                type="number"
                step="0.1"
                required
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                placeholder="e.g. -1.5 or +5"
                className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Audit Reason (Required)</label>
              <input
                type="text"
                required
                minLength={3}
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Cycle count reconciliation / damaged batch"
                className="w-full px-3 py-2 rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowAdj(false)}
                className="px-4 py-2 font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 font-semibold rounded-lg bg-[#D629AC] dark:bg-[#F34BCB] text-white cursor-pointer"
              >
                Post Ledger Entry
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
