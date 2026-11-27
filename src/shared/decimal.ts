/**
 * Fixed-point arithmetic utilities for NEXORA ERP.
 * - Money ledger / invoices / payments: integer paise (1 INR = 100 paise)
 * - Unit rates & cost per packet: integer millipaise (1 INR = 1000 millipaise -> 3 decimals, e.g. ₹43.125 = 43125)
 * - Quantities: integer milli-units (1 unit = 1000 milli-units -> 3 decimals, e.g. 10.5 L = 10500)
 * - Percentages / GST / Variance: basis points (1% = 100 bps, e.g. 2.5% = 250 bps, 3% = 300 bps)
 */

export type UnitOfMeasure = 'kg' | 'g' | 'litre' | 'ml' | 'piece' | 'packet' | 'carton';

export function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function fromPaise(paise: number): number {
  return paise / 100;
}

export function toMillipaise(rupees: number): number {
  return Math.round(rupees * 1000);
}

export function millipaiseToPaise(millipaise: number): number {
  return Math.round(millipaise / 10);
}

export function paiseToMillipaise(paise: number): number {
  return paise * 10;
}

export function toMilliQty(qty: number): number {
  return Math.round(qty * 1000);
}

export function fromMilliQty(milliQty: number): number {
  return milliQty / 1000;
}

/**
 * Multiplies a milli-quantity by a millipaise unit rate and returns integer paise.
 * (qtyMilli / 1000) * (rateMillipaise / 1000) INR = (qtyMilli * rateMillipaise) / 10000 paise.
 */
export function calcLineCostPaise(qtyMilli: number, rateMillipaise: number): number {
  const num = BigInt(qtyMilli) * BigInt(rateMillipaise);
  // Round half up to nearest paisa
  const sign = num < 0n ? -1n : 1n;
  const abs = num < 0n ? -num : num;
  const rounded = (abs + 5000n) / 10000n;
  return Number(sign * rounded);
}

/**
 * Computes GST split using basis points (e.g. 500 bps = 5%, 250 bps = 2.5%)
 * and place of supply vs factory state.
 */
export function calculateGstBreakdown(
  taxablePaise: number,
  gstRateBps: number,
  customerState: string,
  factoryState: string
): {
  supplyType: 'INTRA_STATE' | 'INTER_STATE';
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  totalPaise: number;
} {
  const isIntra = customerState.trim().toLowerCase() === factoryState.trim().toLowerCase();
  if (isIntra) {
    const halfRateBps = Math.floor(gstRateBps / 2);
    const cgstPaise = Math.round((taxablePaise * halfRateBps) / 10000);
    const sgstPaise = Math.round((taxablePaise * (gstRateBps - halfRateBps)) / 10000);
    const totalTaxPaise = cgstPaise + sgstPaise;
    return {
      supplyType: 'INTRA_STATE',
      cgstPaise,
      sgstPaise,
      igstPaise: 0,
      totalTaxPaise,
      totalPaise: taxablePaise + totalTaxPaise,
    };
  }
  const igstPaise = Math.round((taxablePaise * gstRateBps) / 10000);
  return {
    supplyType: 'INTER_STATE',
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise,
    totalTaxPaise: igstPaise,
    totalPaise: taxablePaise + igstPaise,
  };
}

/**
 * Unit conversion helper supporting kg<->g, litre<->ml, and carton<->packet (with explicit packetsPerCarton).
 */
export function convertQuantity(
  qty: number,
  fromUnit: UnitOfMeasure,
  toUnit: UnitOfMeasure,
  packetsPerCarton?: number
): number {
  if (fromUnit === toUnit) return qty;
  if (fromUnit === 'kg' && toUnit === 'g') return qty * 1000;
  if (fromUnit === 'g' && toUnit === 'kg') return qty / 1000;
  if (fromUnit === 'litre' && toUnit === 'ml') return qty * 1000;
  if (fromUnit === 'ml' && toUnit === 'litre') return qty / 1000;
  if (fromUnit === 'carton' && toUnit === 'packet') {
    if (!packetsPerCarton || packetsPerCarton <= 0) {
      throw new Error('packetsPerCarton configuration is required to convert cartons to packets');
    }
    return qty * packetsPerCarton;
  }
  if (fromUnit === 'packet' && toUnit === 'carton') {
    if (!packetsPerCarton || packetsPerCarton <= 0) {
      throw new Error('packetsPerCarton configuration is required to convert packets to cartons');
    }
    return qty / packetsPerCarton;
  }
  throw new Error(`Unsupported unit conversion from ${fromUnit} to ${toUnit}`);
}

/**
 * Variance percentage in basis points: ((actual - planned) / planned) * 10000
 * Example: 10.5 vs 10 => +500 bps (+5.00%)
 * Example: 188 vs 200 => -600 bps (-6.00%)
 */
export function calcVarianceBps(actualMilli: number, plannedMilli: number): number {
  if (plannedMilli <= 0) return 0;
  return Math.round(((actualMilli - plannedMilli) * 10000) / plannedMilli);
}

/**
 * Determines variance status relative to tolerance (default 300 bps = 3%).
 * For consumption: positive variance > tolerance is WARNING/CRITICAL (over-consumption).
 * For yield: negative variance < -tolerance is WARNING/CRITICAL (under-yield).
 */
export function classifyVariance(
  varianceBps: number,
  toleranceBps: number,
  kind: 'CONSUMPTION' | 'YIELD'
): 'NORMAL' | 'WARNING' | 'CRITICAL' {
  const absVar = Math.abs(varianceBps);
  const isUnfavorable =
    kind === 'CONSUMPTION' ? varianceBps > toleranceBps : varianceBps < -toleranceBps;
  if (isUnfavorable) {
    return absVar >= toleranceBps * 2 ? 'CRITICAL' : 'WARNING';
  }
  if (absVar > toleranceBps) {
    return 'WARNING';
  }
  return 'NORMAL';
}

export function formatINR(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function formatQty(milliQty: number, unit: string): string {
  const val = milliQty / 1000;
  const formatted = Number.isInteger(val)
    ? val.toString()
    : val.toFixed(3).replace(/\.?0+$/, '');
  return `${formatted} ${unit}`;
}
