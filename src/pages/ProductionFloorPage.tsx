import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Factory, Layers, PackagePlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import {
  calcVarianceBps,
  classifyVariance,
  formatINR,
  formatQty,
} from '../shared/decimal.ts';
import type {
  MaterialDto,
  ProductBomConfigDto,
  ProductionRunDto,
  SupplierDto,
} from '../shared/types.ts';

interface PurchaseRecord {
  id: number;
  grnNumber: string;
  supplierName: string;
  supplierInvoiceNo: string;
  purchaseDate: string;
  totalAmountPaise: number;
}

export function ProductionFloorPage() {
  const { apiFetch } = useAuth();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'run' | 'purchase' | 'history' | 'bom'>('run');
  const [boms, setBoms] = useState<ProductBomConfigDto[]>([]);
  const [materials, setMaterials] = useState<MaterialDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [runs, setRuns] = useState<ProductionRunDto[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Production Run Form
  const [selectedProductId, setSelectedProductId] = useState<number>(0);
  const [batchSize, setBatchSize] = useState<number>(1);
  const [actualQtys, setActualQtys] = useState<Record<number, string>>({});
  const [actualGoodPackets, setActualGoodPackets] = useState<string>('188');
  const [damagedPouches, setDamagedPouches] = useState<string>('6');
  const [cartonsUsed, setCartonsUsed] = useState<string>('9');
  const [labourCost, setLabourCost] = useState<string>('1200');
  const [overheadCost, setOverheadCost] = useState<string>('600');
  const [runNotes, setRunNotes] = useState<string>('');
  const [submittingRun, setSubmittingRun] = useState(false);

  // Purchase Form
  const [purSupplierId, setPurSupplierId] = useState<number>(0);
  const [purMaterialId, setPurMaterialId] = useState<number>(0);
  const [purQty, setPurQty] = useState<string>('60');
  const [purRate, setPurRate] = useState<string>('45');
  const [purInvoiceNo, setPurInvoiceNo] = useState<string>('KAM/26-27/1042');
  const [purBatchNo, setPurBatchNo] = useState<string>('FLR-2611-A');
  const [purExpiry, setPurExpiry] = useState<string>('2027-08-31');
  const [submittingPur, setSubmittingPur] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [master, runList, purchaseList] = await Promise.all([
        apiFetch<{
          boms: ProductBomConfigDto[];
          materials: MaterialDto[];
          suppliers: SupplierDto[];
        }>('/api/master/overview'),
        apiFetch<ProductionRunDto[]>('/api/production'),
        apiFetch<PurchaseRecord[]>('/api/purchases'),
      ]);
      setBoms(master.boms);
      setMaterials(master.materials);
      setSuppliers(master.suppliers);
      setRuns(runList);
      setPurchases(purchaseList);

      if (!selectedProductId && master.boms.length > 0) {
        setSelectedProductId(master.boms[0].productId);
      }
      if (!purSupplierId && master.suppliers.length > 0) {
        setPurSupplierId(master.suppliers[0].id);
      }
      if (!purMaterialId && master.materials.length > 0) {
        setPurMaterialId(master.materials[0].id);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load production data');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, pushToast, purMaterialId, purSupplierId, selectedProductId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeBom = useMemo(
    () => boms.find((b) => b.productId === selectedProductId) ?? null,
    [boms, selectedProductId]
  );

  // Auto-populate planned ingredient quantities when product or batchSize changes
  useEffect(() => {
    if (!activeBom) return;
    const defaults: Record<number, string> = {};
    for (const ing of activeBom.ingredients) {
      defaults[ing.materialId] = String((ing.qtyPerBatchMilli / 1000) * batchSize);
    }
    setActualQtys(defaults);
  }, [activeBom, batchSize]);

  const materialMap = useMemo(
    () => new Map(materials.map((m) => [m.id, m])),
    [materials]
  );

  // Live planned vs actual preview
  const expectedPackets = activeBom ? Math.round(activeBom.expectedOutputPackets * batchSize) : 0;
  const goodPktsNum = Number(actualGoodPackets) || 0;
  const yieldVarBps = calcVarianceBps(goodPktsNum * 1000, expectedPackets * 1000);
  const yieldStatus = classifyVariance(yieldVarBps, 300, 'YIELD');

  const handleConfirmRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBom) return;
    setSubmittingRun(true);
    try {
      const created = await apiFetch<ProductionRunDto>('/api/production', {
        method: 'POST',
        body: JSON.stringify({
          productId: activeBom.productId,
          batchSize,
          actualIngredients: activeBom.ingredients.map((ing) => ({
            materialId: ing.materialId,
            actualQty: Number(actualQtys[ing.materialId] ?? 0),
          })),
          actualGoodPackets: Number(actualGoodPackets),
          damagedPouches: Number(damagedPouches),
          cartonsUsed: Number(cartonsUsed),
          labourCostRupees: Number(labourCost),
          overheadCostRupees: Number(overheadCost),
          runDate: new Date().toISOString().slice(0, 10),
          notes: runNotes || undefined,
          idempotencyKey: `UI-RUN-${Date.now()}`,
        }),
      });
      pushToast(
        'success',
        `Production Run ${created.runNumber} confirmed. Cost/pkt: ₹${(
          created.costPerPacketMillipaise / 1000
        ).toFixed(2)}`
      );
      setTab('history');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Production confirmation failed');
    } finally {
      setSubmittingRun(false);
    }
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingPur(true);
    try {
      const res = await apiFetch<{ grnNumber: string }>('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: purSupplierId,
          supplierInvoiceNo: purInvoiceNo,
          purchaseDate: new Date().toISOString().slice(0, 10),
          items: [
            {
              materialId: purMaterialId,
              qty: Number(purQty),
              rateRupees: Number(purRate),
              batchNo: purBatchNo,
              expiryDate: purExpiry,
            },
          ],
        }),
      });
      pushToast('success', `Recorded GRN ${res.grnNumber}. Raw stock & weighted avg updated.`);
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Purchase failed');
    } finally {
      setSubmittingPur(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">
            Production Floor, BOM & Costing
          </h1>
          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-1">
            Issue raw materials against recipes, record actual output & wastage, and compute
            weighted-average cost per packet
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          {[
            { id: 'run', label: 'Log Production Run' },
            { id: 'purchase', label: 'Raw Purchases (GRN)' },
            { id: 'history', label: `Run History & Cost (${runs.length})` },
            { id: 'bom', label: 'BOM Recipes' },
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
          {/* TAB 1: LOG PRODUCTION RUN */}
          {tab === 'run' && activeBom && (
            <form onSubmit={handleConfirmRun} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-5">
                <div className="flex items-center gap-2">
                  <Factory className="w-4 h-4 text-[#D629AC] dark:text-[#F34BCB]" />
                  <h2 className="text-sm font-display font-bold">
                    1. Select Product & Issue Raw Materials
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Finished Product</label>
                    <select
                      value={selectedProductId}
                      onChange={(e) => setSelectedProductId(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
                    >
                      {boms.map((b) => (
                        <option key={b.productId} value={b.productId}>
                          {b.productName} ({b.bomCode} v{b.version})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      Batch Size (1 batch = {activeBom.expectedOutputPackets} pkts)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      value={batchSize}
                      onChange={(e) => setBatchSize(Math.max(0.5, Number(e.target.value) || 1))}
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                </div>

                {/* Ingredients Planned vs Actual */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                        <th className="py-2 pr-3">Ingredient</th>
                        <th className="py-2 pr-3 text-right">Stock Avail</th>
                        <th className="py-2 pr-3 text-right">BOM Planned</th>
                        <th className="py-2 pr-3 text-right">Actual Issued</th>
                        <th className="py-2 text-right">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                      {activeBom.ingredients.map((ing) => {
                        const mat = materialMap.get(ing.materialId);
                        const avail = mat ? mat.currentQtyMilli / 1000 : 0;
                        const planned = (ing.qtyPerBatchMilli / 1000) * batchSize;
                        const actual = Number(actualQtys[ing.materialId] ?? planned);
                        const varBps = calcVarianceBps(actual * 1000, planned * 1000);
                        const varStatus = classifyVariance(varBps, 300, 'CONSUMPTION');
                        const short = actual > avail;

                        return (
                          <tr key={ing.id}>
                            <td className="py-2.5 pr-3 font-semibold">{ing.materialName}</td>
                            <td
                              className={`py-2.5 pr-3 text-right font-mono tabular-nums ${
                                short ? 'text-rose-500 font-bold' : ''
                              }`}
                            >
                              {avail} {ing.unit}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                              {planned} {ing.unit}
                            </td>
                            <td className="py-2.5 pr-3 text-right">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={actualQtys[ing.materialId] ?? ''}
                                onChange={(e) =>
                                  setActualQtys((prev) => ({
                                    ...prev,
                                    [ing.materialId]: e.target.value,
                                  }))
                                }
                                className="w-20 px-2 py-1 text-right font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/30 bg-transparent"
                              />
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums">
                              <span
                                className={
                                  varStatus !== 'NORMAL'
                                    ? 'text-amber-500 font-bold'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }
                              >
                                {varBps > 0 ? `+${(varBps / 100).toFixed(1)}%` : `${(varBps / 100).toFixed(1)}%`}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right: Output, Packaging, Overheads */}
              <div className="lg:col-span-5 p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4">
                <h2 className="text-sm font-display font-bold">
                  2. Output, Packaging & Overheads
                </h2>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Expected Packets</label>
                    <div className="px-3 py-2 rounded-lg bg-[#F8F7FC] dark:bg-[#100D1D] font-mono font-bold">
                      {expectedPackets} pkts
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Actual Good Packets</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={actualGoodPackets}
                      onChange={(e) => setActualGoodPackets(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Damaged Pouches</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={damagedPouches}
                      onChange={(e) => setDamagedPouches(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Cartons Used</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={cartonsUsed}
                      onChange={(e) => setCartonsUsed(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Labour Cost (₹)</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={labourCost}
                      onChange={(e) => setLabourCost(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Gas / Power Cost (₹)</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={overheadCost}
                      onChange={(e) => setOverheadCost(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/20 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/20 bg-[#F8F7FC] dark:bg-[#2C1747]/35 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold">Live Yield Variance</p>
                    <p className="text-[#5C4E7A] dark:text-[#B6A9D9]">
                      {goodPktsNum} vs {expectedPackets} expected
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold">
                      {yieldVarBps > 0
                        ? `+${(yieldVarBps / 100).toFixed(1)}%`
                        : `${(yieldVarBps / 100).toFixed(1)}%`}
                    </span>
                    <StatusBadge status={yieldStatus} />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Shift / Run Notes</label>
                  <input
                    type="text"
                    value={runNotes}
                    onChange={(e) => setRunNotes(e.target.value)}
                    placeholder="e.g. Morning batch · minor sealing wastage"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingRun}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#D629AC] dark:bg-[#F34BCB] hover:bg-[#B81F93] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {submittingRun
                    ? 'Posting Atomic Ledger Entries...'
                    : 'Confirm Production Run & Update Stock'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: PURCHASES */}
          {tab === 'purchase' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreatePurchase}
                className="lg:col-span-5 p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4"
              >
                <div className="flex items-center gap-2">
                  <PackagePlus className="w-4 h-4 text-[#6D54E8] dark:text-[#9D8CFF]" />
                  <h2 className="text-sm font-display font-bold">Record Goods Receipt (GRN)</h2>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Supplier</label>
                    <select
                      value={purSupplierId}
                      onChange={(e) => setPurSupplierId(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold mb-1">Raw / Packaging Material</label>
                    <select
                      value={purMaterialId}
                      onChange={(e) => setPurMaterialId(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#100D1D]"
                    >
                      {materials.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} (Current: {formatQty(m.currentQtyMilli, m.unit)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">Quantity Received</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        required
                        value={purQty}
                        onChange={(e) => setPurQty(e.target.value)}
                        className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Purchase Rate (₹/unit)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.1"
                        required
                        value={purRate}
                        onChange={(e) => setPurRate(e.target.value)}
                        className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">Supplier Invoice No.</label>
                      <input
                        type="text"
                        required
                        value={purInvoiceNo}
                        onChange={(e) => setPurInvoiceNo(e.target.value)}
                        className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Batch No.</label>
                      <input
                        type="text"
                        value={purBatchNo}
                        onChange={(e) => setPurBatchNo(e.target.value)}
                        className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold mb-1">Expiry Date</label>
                    <input
                      type="date"
                      value={purExpiry}
                      onChange={(e) => setPurExpiry(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-transparent"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingPur}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#6D54E8] hover:bg-[#5B42D6] text-white text-sm font-bold cursor-pointer"
                >
                  {submittingPur ? 'Recording...' : 'Confirm Goods Receipt'}
                </button>
              </form>

              <div className="lg:col-span-7 p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
                <h2 className="text-sm font-display font-bold">Recent Purchases ({purchases.length})</h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                        <th className="py-2 pr-3">GRN</th>
                        <th className="py-2 pr-3">Supplier</th>
                        <th className="py-2 pr-3">Inv Ref</th>
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                      {purchases.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-3 font-mono font-bold">{p.grnNumber}</td>
                          <td className="py-2.5 pr-3">{p.supplierName}</td>
                          <td className="py-2.5 pr-3 font-mono">{p.supplierInvoiceNo}</td>
                          <td className="py-2.5 pr-3">{p.purchaseDate}</td>
                          <td className="py-2.5 text-right font-mono font-bold tabular-nums">
                            {formatINR(p.totalAmountPaise)}
                          </td>
                        </tr>
                      ))}
                      {purchases.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-[#5C4E7A] dark:text-[#B6A9D9]">
                            No purchase receipts recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PRODUCTION RUN HISTORY & COSTING */}
          {tab === 'history' && (
            <div className="space-y-4">
              {runs.length === 0 ? (
                <div className="p-10 text-center rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                  No production runs confirmed yet.
                </div>
              ) : (
                runs.map((run) => {
                  const costPerPkt = run.costPerPacketMillipaise / 1000;
                  return (
                    <div
                      key={run.id}
                      className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-mono font-bold text-base">{run.runNumber}</span>
                            <StatusBadge status={run.yieldVarianceStatus} />
                            <span className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                              {run.runDate} · {run.supervisorName}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold">
                            {run.productName} · Output: {run.actualGoodPackets} good pkts (Expected{' '}
                            {run.expectedOutputPackets}) · Yield Variance:{' '}
                            <span className="font-mono">
                              {(run.yieldVarianceBps / 100).toFixed(1)}%
                            </span>
                          </p>
                        </div>

                        <div className="md:text-right">
                          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                            Cost / Good Packet (Weighted Avg + Overheads)
                          </p>
                          <p className="text-xl font-display font-bold font-mono tabular-nums text-[#D629AC] dark:text-[#F34BCB]">
                            ₹{costPerPkt.toFixed(2)}{' '}
                            <span className="text-xs font-normal text-emerald-600 dark:text-emerald-400">
                              (Margin: {(run.grossMarginBps / 100).toFixed(1)}% vs{' '}
                              {formatINR(run.sellingPricePaise)})
                            </span>
                          </p>
                        </div>
                      </div>

                      {/* Cost Breakdown Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-3.5 rounded-xl bg-[#F8F7FC] dark:bg-[#100D1D] text-xs">
                        <div>
                          <span className="text-[#5C4E7A] dark:text-[#B6A9D9]">Ingredients</span>
                          <p className="font-mono font-bold mt-0.5">{formatINR(run.materialCostPaise)}</p>
                        </div>
                        <div>
                          <span className="text-[#5C4E7A] dark:text-[#B6A9D9]">Packaging</span>
                          <p className="font-mono font-bold mt-0.5">{formatINR(run.packagingCostPaise)}</p>
                        </div>
                        <div>
                          <span className="text-[#5C4E7A] dark:text-[#B6A9D9]">Labour</span>
                          <p className="font-mono font-bold mt-0.5">{formatINR(run.labourCostPaise)}</p>
                        </div>
                        <div>
                          <span className="text-[#5C4E7A] dark:text-[#B6A9D9]">Gas / Power</span>
                          <p className="font-mono font-bold mt-0.5">{formatINR(run.overheadCostPaise)}</p>
                        </div>
                        <div>
                          <span className="text-[#5C4E7A] dark:text-[#B6A9D9]">Total Run Cost</span>
                          <p className="font-mono font-bold mt-0.5 text-[#6D54E8] dark:text-[#9D8CFF]">
                            {formatINR(run.totalCostPaise)}
                          </p>
                        </div>
                      </div>

                      {/* Material Variance Table */}
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/15 text-[#5C4E7A] dark:text-[#B6A9D9]">
                              <th className="py-2 pr-3">Material</th>
                              <th className="py-2 pr-3 text-right">Planned</th>
                              <th className="py-2 pr-3 text-right">Actual</th>
                              <th className="py-2 pr-3 text-right">W.Avg Rate</th>
                              <th className="py-2 pr-3 text-right">Cost</th>
                              <th className="py-2 text-right">Variance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/10">
                            {run.issues.map((iss) => (
                              <tr key={iss.id}>
                                <td className="py-2 pr-3 font-medium">
                                  {iss.materialName}
                                  {iss.damagedQtyMilli > 0 && (
                                    <span className="ml-1.5 text-rose-500">
                                      (incl. {iss.damagedQtyMilli / 1000} damaged)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">
                                  {formatQty(iss.plannedQtyMilli, iss.unit)}
                                </td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">
                                  {formatQty(iss.actualQtyMilli, iss.unit)}
                                </td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">
                                  ₹{(iss.rateMillipaise / 1000).toFixed(3)}
                                </td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">
                                  {formatINR(iss.costPaise)}
                                </td>
                                <td className="py-2 text-right">
                                  <span className="inline-flex items-center gap-1.5 font-mono">
                                    {iss.varianceBps > 0 ? `+${(iss.varianceBps / 100).toFixed(1)}%` : `${(iss.varianceBps / 100).toFixed(1)}%`}
                                    {iss.varianceStatus !== 'NORMAL' ? (
                                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                                    ) : (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                                    )}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 4: SHARED BOM RECIPES */}
          {tab === 'bom' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {boms.map((b) => (
                <div
                  key={b.mappingId}
                  className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E] space-y-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-[#6D54E8] dark:text-[#9D8CFF]" />
                        <h3 className="text-sm font-display font-bold">{b.productName}</h3>
                      </div>
                      <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5">
                        Recipe: {b.bomName} ({b.bomCode} v{b.version}) · Expected Yield:{' '}
                        <strong className="font-mono">{b.expectedOutputPackets} pkts/batch</strong>
                      </p>
                    </div>
                    <StatusBadge status={b.isActive ? 'POSTED' : 'CANCELLED'} />
                  </div>

                  <div className="space-y-2 text-xs">
                    <p className="font-semibold text-[#5C4E7A] dark:text-[#B6A9D9]">
                      Shared Recipe Ingredients (per batch)
                    </p>
                    {b.ingredients.map((ing) => (
                      <div key={ing.id} className="flex justify-between py-1 border-b border-[#2C1747]/8 dark:border-[#9D8CFF]/10">
                        <span>{ing.materialName}</span>
                        <span className="font-mono font-semibold">
                          {formatQty(ing.qtyPerBatchMilli, ing.unit)}
                        </span>
                      </div>
                    ))}
                    <p className="font-semibold text-[#5C4E7A] dark:text-[#B6A9D9] pt-2">
                      Pack-Size Packaging Requirements
                    </p>
                    <div className="flex justify-between py-1 border-b border-[#2C1747]/8 dark:border-[#9D8CFF]/10">
                      <span>{b.pouchMaterialName}</span>
                      <span className="font-mono font-semibold">
                        {b.pouchQtyPerBatchMilli / 1000} pieces
                      </span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span>{b.cartonMaterialName}</span>
                      <span className="font-mono font-semibold">
                        {b.cartonQtyPerBatchMilli / 1000} pieces
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
