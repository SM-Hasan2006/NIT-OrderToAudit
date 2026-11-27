export type UserRole = 'SALESMAN' | 'ADMIN' | 'PRODUCTION' | 'ACCOUNTANT' | 'OWNER';

export type OrderStatus =
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'INVOICED'
  | 'PARTIALLY_DISPATCHED'
  | 'DISPATCHED';

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
}

export interface MaterialDto {
  id: number;
  code: string;
  name: string;
  category: 'RAW_MATERIAL' | 'PACKAGING';
  unit: string;
  standardRatePaise: number;
  weightedAvgRateMillipaise: number;
  reorderLevelMilli: number;
  currentQtyMilli: number;
  isLowStock: boolean;
}

export interface ProductDto {
  id: number;
  sku: string;
  name: string;
  category: string;
  packSizeGrams: number;
  unit: string;
  packetsPerCarton: number;
  sellingPricePaise: number;
  gstRateBps: number;
  hsnCode: string;
  isActive: boolean;
  currentQtyPackets: number;
}

export interface CustomerDto {
  id: number;
  code: string;
  name: string;
  customerType: 'RETAILER' | 'DISTRIBUTOR';
  gstin: string;
  state: string;
  billingAddress: string;
  shippingAddress: string;
  phone: string;
  creditLimitPaise: number;
  paymentTerms: string;
  assignedSalesmanId: number | null;
}

export interface SupplierDto {
  id: number;
  code: string;
  name: string;
  gstin: string;
  state: string;
  address: string;
  phone: string;
}

export interface BomIngredientDto {
  id: number;
  materialId: number;
  materialName: string;
  materialCode: string;
  qtyPerBatchMilli: number;
  unit: string;
  weightedAvgRateMillipaise: number;
}

export interface ProductBomConfigDto {
  mappingId: number;
  productId: number;
  productName: string;
  sku: string;
  packSizeGrams: number;
  bomId: number;
  bomCode: string;
  bomName: string;
  version: string;
  expectedOutputPackets: number;
  pouchMaterialId: number;
  pouchMaterialName: string;
  pouchQtyPerBatchMilli: number;
  cartonMaterialId: number;
  cartonMaterialName: string;
  cartonQtyPerBatchMilli: number;
  isActive: boolean;
  effectiveDate: string;
  ingredients: BomIngredientDto[];
}

export interface ProductionRunDto {
  id: number;
  runNumber: string;
  productId: number;
  productName: string;
  sku: string;
  bomId: number;
  bomName: string;
  batchSizeMilli: number;
  expectedOutputPackets: number;
  actualGoodPackets: number;
  damagedPouches: number;
  cartonsUsed: number;
  scrapKgMilli: number;
  labourCostPaise: number;
  overheadCostPaise: number;
  materialCostPaise: number;
  packagingCostPaise: number;
  totalCostPaise: number;
  costPerPacketMillipaise: number;
  yieldVarianceBps: number;
  yieldVarianceStatus: 'NORMAL' | 'WARNING' | 'CRITICAL';
  runDate: string;
  notes: string | null;
  supervisorName: string;
  sellingPricePaise: number;
  grossMarginPaise: number;
  grossMarginBps: number;
  issues: Array<{
    id: number;
    materialId: number;
    materialName: string;
    itemRole: 'INGREDIENT' | 'PACKAGING';
    plannedQtyMilli: number;
    actualQtyMilli: number;
    damagedQtyMilli: number;
    unit: string;
    rateMillipaise: number;
    costPaise: number;
    varianceBps: number;
    varianceStatus: 'NORMAL' | 'WARNING' | 'CRITICAL';
  }>;
}

export interface SalesOrderItemDto {
  id: number;
  productId: number;
  productName: string;
  sku: string;
  qtyPackets: number;
  unitPricePaise: number;
  gstRateBps: number;
  lineTotalPaise: number;
  availableStockPackets: number;
  shortagePackets: number;
}

export interface SalesOrderDto {
  id: number;
  orderNumber: string;
  customerId: number;
  customerName: string;
  customerType: 'RETAILER' | 'DISTRIBUTOR';
  customerState: string;
  customerGstin: string;
  salesmanId: number;
  salesmanName: string;
  orderDate: string;
  status: OrderStatus;
  subtotalPaise: number;
  cgstPreviewPaise: number;
  sgstPreviewPaise: number;
  igstPreviewPaise: number;
  taxPaise: number;
  totalPaise: number;
  supplyType: 'INTRA_STATE' | 'INTER_STATE';
  hasStockShortage: boolean;
  totalShortagePackets: number;
  notes: string | null;
  rejectionReason: string | null;
  invoiceId: number | null;
  invoiceNumber: string | null;
  items: SalesOrderItemDto[];
}

export interface InvoiceDto {
  id: number;
  invoiceNumber: string;
  financialYear: string;
  orderId: number;
  orderNumber: string;
  customerId: number;
  customerName: string;
  customerGstin: string;
  customerState: string;
  customerAddress: string;
  invoiceDate: string;
  dueDate: string;
  placeOfSupply: string;
  supplyType: 'INTRA_STATE' | 'INTER_STATE';
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  paidPaise: number;
  creditNotePaise: number;
  outstandingPaise: number;
  dispatchedQtyPackets: number;
  orderedQtyPackets: number;
  status: 'POSTED' | 'CANCELLED';
  items: Array<{
    id: number;
    productId: number;
    hsnCode: string;
    description: string;
    qtyPackets: number;
    ratePaise: number;
    taxablePaise: number;
    gstRateBps: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalPaise: number;
  }>;
}

export interface BenchmarkCheckResult {
  key: string;
  label: string;
  expected: string;
  actual: string;
  passed: boolean;
}
