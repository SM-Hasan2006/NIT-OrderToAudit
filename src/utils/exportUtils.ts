import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { InvoiceDto } from '../shared/types.ts';

function fmtCurrencyPlain(paise: number): string {
  return `Rs. ${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>
) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function downloadReportPdf(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>
) {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait' });
  doc.setFontSize(14);
  doc.setTextColor(44, 23, 71);
  doc.text(`NEXORA ERP — ${title}`, 14, 16);
  doc.setFontSize(9);
  doc.setTextColor(90, 80, 110);
  doc.text(subtitle, 14, 22);

  autoTable(doc, {
    startY: 27,
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [44, 23, 71], textColor: [255, 255, 255] },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function downloadGstInvoicePdf(
  invoice: InvoiceDto,
  factorySettings: Record<string, string>
) {
  const doc = new jsPDF();
  const companyName = factorySettings.factory_name || 'Kaveri Heritage Foods Pvt. Ltd.';
  const companyAddress =
    factorySettings.factory_address ||
    'Plot 14, SIDCO Industrial Estate, Tiruchirappalli, Tamil Nadu - 620015';
  const companyGstin = factorySettings.factory_gstin || '33AAACN4821K1Z5';
  const companyState = factorySettings.factory_state || 'Tamil Nadu';

  // Header Banner
  doc.setFillColor(44, 23, 71);
  doc.rect(0, 0, 210, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('TAX INVOICE', 14, 14);
  doc.setFontSize(9);
  doc.text(companyName, 14, 21);
  doc.text(`GSTIN: ${companyGstin} | State: ${companyState}`, 14, 26);

  doc.setFontSize(10);
  doc.text(`Invoice No: ${invoice.invoiceNumber}`, 196, 14, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(`FY: ${invoice.financialYear} | Date: ${invoice.invoiceDate}`, 196, 20, {
    align: 'right',
  });
  doc.text(`Status: ${invoice.status}`, 196, 26, { align: 'right' });

  // Supplier & Customer Blocks
  doc.setTextColor(30, 20, 50);
  doc.setFontSize(9);
  doc.text('Supplier Address:', 14, 39);
  doc.setFontSize(8.5);
  doc.text(doc.splitTextToSize(companyAddress, 85), 14, 44);

  doc.setFontSize(9);
  doc.text('Billed & Shipped To:', 110, 39);
  doc.setFontSize(8.5);
  doc.text(invoice.customerName, 110, 44);
  doc.text(doc.splitTextToSize(invoice.customerAddress, 85), 110, 49);
  doc.text(`Customer GSTIN: ${invoice.customerGstin || 'Unregistered'}`, 110, 59);
  doc.text(
    `Place of Supply: ${invoice.placeOfSupply} (${
      invoice.supplyType === 'INTRA_STATE' ? 'Intra-State CGST+SGST' : 'Inter-State IGST'
    })`,
    110,
    64
  );

  // Line items table
  autoTable(doc, {
    startY: 72,
    head: [
      [
        '#',
        'Item Description',
        'HSN',
        'Qty',
        'Rate',
        'Taxable',
        'CGST',
        'SGST',
        'IGST',
        'Total',
      ],
    ],
    body: invoice.items.map((item, idx) => [
      String(idx + 1),
      item.description,
      item.hsnCode,
      `${item.qtyPackets} pkts`,
      fmtCurrencyPlain(item.ratePaise),
      fmtCurrencyPlain(item.taxablePaise),
      fmtCurrencyPlain(item.cgstPaise),
      fmtCurrencyPlain(item.sgstPaise),
      fmtCurrencyPlain(item.igstPaise),
      fmtCurrencyPlain(item.totalPaise),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [44, 23, 71], textColor: [255, 255, 255] },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Tax & Payment Summary
  doc.setFontSize(9);
  doc.text(`Taxable Value: ${fmtCurrencyPlain(invoice.taxablePaise)}`, 196, finalY, { align: 'right' });
  if (invoice.supplyType === 'INTRA_STATE') {
    doc.text(`CGST (2.5%): ${fmtCurrencyPlain(invoice.cgstPaise)}`, 196, finalY + 5, { align: 'right' });
    doc.text(`SGST (2.5%): ${fmtCurrencyPlain(invoice.sgstPaise)}`, 196, finalY + 10, { align: 'right' });
  } else {
    doc.text(`IGST (5.0%): ${fmtCurrencyPlain(invoice.igstPaise)}`, 196, finalY + 5, { align: 'right' });
  }
  doc.setFontSize(11);
  doc.text(`Invoice Total: ${fmtCurrencyPlain(invoice.totalPaise)}`, 196, finalY + 17, { align: 'right' });
  doc.setFontSize(9);
  doc.text(`Payments Received: ${fmtCurrencyPlain(invoice.paidPaise)}`, 196, finalY + 23, { align: 'right' });
  doc.text(`Balance Outstanding: ${fmtCurrencyPlain(invoice.outstandingPaise)}`, 196, finalY + 28, {
    align: 'right',
  });

  doc.setFontSize(8);
  doc.setTextColor(100, 90, 120);
  doc.text(`Order Ref: ${invoice.orderNumber} | Due Date: ${invoice.dueDate}`, 14, finalY + 10);
  doc.text('This is a system-generated GST tax invoice from NEXORA ERP.', 14, finalY + 28);

  doc.save(`${invoice.invoiceNumber.replace(/\//g, '-')}.pdf`);
}
