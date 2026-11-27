import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Play,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { formatINR } from '../shared/decimal.ts';
import type { BenchmarkCheckResult } from '../shared/types.ts';

interface DashboardPayload {
  kpis: {
    todayOrdersCount: number;
    totalOrdersCount: number;
    pendingOrdersCount: number;
    approvedOrdersCount: number;
    todaySalesPaise: number;
    monthlySalesPaise: number;
    productionTodayPackets: number;
    totalProductionPackets: number;
    totalReceivablesPaise: number;
    overdueReceivablesPaise: number;
    varianceAlertsCount: number;
    lowStockCount: number;
    latestCostPerPacketMillipaise: number;
    latestProductName: string;
    finishedGoodsTotalPackets: number;
  };
  varianceAlerts: Array<{
    runNumber: string;
    productName: string;
    metric: string;
    variancePct: number;
    status: 'WARNING' | 'CRITICAL';
  }>;
  lowStockMaterials: Array<{
    id: number;
    name: string;
    unit: string;
    currentQtyMilli: number;
    reorderLevelMilli: number;
  }>;
  finishedGoods: Array<{
    id: number;
    sku: string;
    name: string;
    sellingPricePaise: number;
    stockPackets: number;
  }>;
  charts: {
    productSales: Array<{ name: string; packets: number; revenueRupees: number }>;
    materialConsumption: Array<{ name: string; planned: number; actual: number; unit: string }>;
    customerReceivables: Array<{
      name: string;
      billedRupees: number;
      paidRupees: number;
      outstandingRupees: number;
    }>;
    productionVsSales: Array<{
      name: string;
      produced: number;
      sold: number;
      closingStock: number;
    }>;
  };
}

export function OwnerDashboardPage() {
  const { apiFetch, user } = useAuth();
  const { pushToast } = useToast();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [benchmark, setBenchmark] = useState<{
    allPassed: boolean;
    checks: BenchmarkCheckResult[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningBenchmark, setRunningBenchmark] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dash, bench] = await Promise.all([
        apiFetch<DashboardPayload>('/api/dashboard'),
        apiFetch<{ allPassed: boolean; checks: BenchmarkCheckResult[] }>('/api/benchmark/verify'),
      ]);
      setData(dash);
      setBenchmark(bench);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRunBenchmark = async () => {
    setRunningBenchmark(true);
    try {
      await apiFetch('/api/benchmark/run', { method: 'POST' });
      pushToast('success', 'Executed Section 5 Benchmark (Steps 1–9) against database.');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Benchmark execution failed');
    } finally {
      setRunningBenchmark(false);
    }
  };

  const handleResetBenchmark = async () => {
    setRunningBenchmark(true);
    try {
      await apiFetch('/api/benchmark/reset', { method: 'POST' });
      pushToast('success', 'Database reset to clean Section 5 Opening Master Data.');
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setRunningBenchmark(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl bg-white/60 dark:bg-[#1A122E] animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-white/60 dark:bg-[#1A122E] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const { kpis } = data;
  const costPerPacket = kpis.latestCostPerPacketMillipaise / 1000;

  return (
    <div className="space-y-6">
      {/* Header & Benchmark Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">
            Executive Factory Overview
          </h1>
          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-1">
            Live database metrics across orders, production runs, stock ledger, costing, and
            receivables
          </p>
        </div>

        {(user?.role === 'OWNER' || user?.role === 'ADMIN') && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={runningBenchmark}
              onClick={handleResetBenchmark}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 hover:border-[#6D54E8] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Opening Stock</span>
            </button>
            <button
              type="button"
              disabled={runningBenchmark}
              onClick={handleRunBenchmark}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#D629AC] dark:bg-[#F34BCB] hover:bg-[#B81F93] dark:hover:bg-[#E035B6] text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningBenchmark ? 'Running...' : 'Run Benchmark (Steps 1–9)'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <p className="text-xs font-medium text-[#5C4E7A] dark:text-[#B6A9D9]">Monthly Sales (GST Incl.)</p>
          <p className="mt-2 text-2xl font-display font-bold tabular-nums">
            {formatINR(kpis.monthlySalesPaise)}
          </p>
          <p className="mt-1.5 text-xs text-[#5C4E7A] dark:text-[#B6A9D9] tabular-nums">
            Orders: {kpis.totalOrdersCount} total · {kpis.pendingOrdersCount} pending
          </p>
        </div>

        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <p className="text-xs font-medium text-[#5C4E7A] dark:text-[#B6A9D9]">
            Cost per Good Packet
          </p>
          <p className="mt-2 text-2xl font-display font-bold tabular-nums text-[#D629AC] dark:text-[#F34BCB]">
            {costPerPacket > 0 ? `₹${costPerPacket.toFixed(2)}` : 'No Runs Yet'}
          </p>
          <p className="mt-1.5 text-xs text-[#5C4E7A] dark:text-[#B6A9D9] tabular-nums">
            {kpis.latestProductName} · Produced: {kpis.totalProductionPackets} pkts
          </p>
        </div>

        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <p className="text-xs font-medium text-[#5C4E7A] dark:text-[#B6A9D9]">
            Outstanding Receivables
          </p>
          <p className="mt-2 text-2xl font-display font-bold tabular-nums">
            {formatINR(kpis.totalReceivablesPaise)}
          </p>
          <p className="mt-1.5 text-xs text-[#5C4E7A] dark:text-[#B6A9D9] tabular-nums">
            Overdue: {formatINR(kpis.overdueReceivablesPaise)}
          </p>
        </div>

        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <p className="text-xs font-medium text-[#5C4E7A] dark:text-[#B6A9D9]">
            Finished Goods & Alerts
          </p>
          <p className="mt-2 text-2xl font-display font-bold tabular-nums">
            {kpis.finishedGoodsTotalPackets} pkts
          </p>
          <p className="mt-1.5 text-xs text-[#5C4E7A] dark:text-[#B6A9D9] tabular-nums">
            Variance alerts: {kpis.varianceAlertsCount} · Low stock: {kpis.lowStockCount}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <h2 className="text-sm font-display font-bold">Production vs Sales & Closing Stock</h2>
          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5">
            Packets produced, dispatched, and current closing inventory
          </p>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.productionVsSales}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(157,140,255,0.15)" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1A122E',
                    borderColor: 'rgba(157,140,255,0.3)',
                    borderRadius: '10px',
                    color: '#F5F2FF',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="produced" name="Produced (pkts)" fill="#9D8CFF" radius={[4, 4, 0, 0]} />
                <Bar dataKey="sold" name="Invoiced (pkts)" fill="#F34BCB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="closingStock" name="Closing Stock" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <h2 className="text-sm font-display font-bold">
            Raw Material Consumption (Planned vs Actual)
          </h2>
          <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-0.5">
            Compares BOM standard issue against actual floor consumption
          </p>
          <div className="h-64 mt-4">
            {data.charts.materialConsumption.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                No production runs logged yet. Run the benchmark or log a production run to see
                consumption variance.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.materialConsumption}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(157,140,255,0.15)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1A122E',
                      borderColor: 'rgba(157,140,255,0.3)',
                      borderRadius: '10px',
                      color: '#F5F2FF',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="planned" name="BOM Planned" fill="#9D8CFF" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="actual" name="Actual Issued" fill="#F34BCB" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Variance Alerts & Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <h2 className="text-sm font-display font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <span>Production Variance Alerts (Tolerance: 3%)</span>
          </h2>
          <div className="mt-4 divide-y divide-[#2C1747]/10 dark:divide-[#9D8CFF]/12">
            {data.varianceAlerts.length === 0 ? (
              <p className="py-6 text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                No variance alerts beyond tolerance.
              </p>
            ) : (
              data.varianceAlerts.map((alert, idx) => (
                <div key={idx} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-semibold">{alert.metric}</p>
                    <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                      {alert.runNumber} · {alert.productName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs font-bold tabular-nums">
                      {alert.variancePct > 0 ? `+${alert.variancePct}%` : `${alert.variancePct}%`}
                    </span>
                    <StatusBadge status={alert.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <h2 className="text-sm font-display font-bold">Finished Goods & Low-Stock Watch</h2>
          <div className="mt-4 space-y-3">
            {data.finishedGoods.map((fg) => (
              <div
                key={fg.id}
                className="flex items-center justify-between py-2 border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/12 text-sm"
              >
                <div>
                  <p className="font-semibold">{fg.name}</p>
                  <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                    SKU: {fg.sku} · Base Price: {formatINR(fg.sellingPricePaise)}
                  </p>
                </div>
                <span className="font-mono font-bold tabular-nums">{fg.stockPackets} pkts</span>
              </div>
            ))}
            {data.lowStockMaterials.length > 0 && (
              <div className="pt-2">
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  Materials Below Reorder Level ({data.lowStockMaterials.length})
                </p>
                {data.lowStockMaterials.map((m) => (
                  <p key={m.id} className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] mt-1 tabular-nums">
                    {m.name}: {(m.currentQtyMilli / 1000).toFixed(2)} {m.unit} (Reorder:{' '}
                    {(m.reorderLevelMilli / 1000).toFixed(2)} {m.unit})
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Section 5 Benchmark Live Verification Table */}
      {benchmark && (
        <div className="p-5 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/18 bg-white dark:bg-[#1A122E]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/15">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#6D54E8] dark:text-[#9D8CFF]" />
              <div>
                <h2 className="text-base font-display font-bold">
                  Section 5 Mandatory Benchmark Verification
                </h2>
                <p className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                  Compares live SQLite ledger & financial tables against the 12 expected NIT Trichy
                  benchmark outcomes
                </p>
              </div>
            </div>
            <StatusBadge status={benchmark.allPassed ? 'DISPATCHED' : 'SUBMITTED'} />
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#2C1747]/12 dark:border-[#9D8CFF]/20 text-[#5C4E7A] dark:text-[#B6A9D9]">
                  <th className="py-2.5 pr-4 font-semibold">Verification Check</th>
                  <th className="py-2.5 pr-4 font-semibold">Expected Result</th>
                  <th className="py-2.5 pr-4 font-semibold">Live Database Value</th>
                  <th className="py-2.5 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C1747]/8 dark:divide-[#9D8CFF]/12">
                {benchmark.checks.map((c) => (
                  <tr key={c.key} className="hover:bg-[#F8F7FC] dark:hover:bg-[#2C1747]/25">
                    <td className="py-2.5 pr-4 font-medium">{c.label}</td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-[#5C4E7A] dark:text-[#B6A9D9]">
                      {c.expected}
                    </td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums font-semibold">{c.actual}</td>
                    <td className="py-2.5 text-right">
                      {c.passed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                          <XCircle className="w-3.5 h-3.5" /> PENDING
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
    </div>
  );
}
