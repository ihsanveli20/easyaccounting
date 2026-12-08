import * as XLSX from "xlsx";
import { parseExcelDate, parseTurkishAmount } from "./excel";

export interface AgingBucketValue {
  label: string;
  amount: number;
}

export interface OdooAgingRow {
  id: string;
  partnerName: string;
  invoiceDate: string;
  atDateAmount: number;
  totalAmount: number;
  buckets: AgingBucketValue[];
}

export interface OdooAgingDataset {
  fileName: string;
  uploadedAt: string;
  summaryAtDate: number;
  summaryTotal: number;
  bucketHeaders: string[];
  rows: OdooAgingRow[];
}

function normHeader(val: unknown): string {
  return String(val ?? "")
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseOdooAgingExcel(
  buffer: ArrayBuffer,
  fileName: string
): OdooAgingDataset {
  const wb = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error("Excel dosyasında sayfa bulunamadı.");
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: "",
  });

  if (matrix.length === 0) {
    throw new Error("Excel dosyası boş görünüyor.");
  }

  // Locate header row (e.g. "Fatura Tarihi" / "Bu Tarihte" / "Toplam" or "At Date" / "Total")
  let headerIdx = -1;
  let dateCol = -1;
  let atDateCol = -1;
  let totalCol = -1;
  let nameCol = 0;

  for (let r = 0; r < Math.min(15, matrix.length); r++) {
    const row = matrix[r] || [];
    let foundAtDate = -1;
    let foundTotal = -1;
    let foundDate = -1;

    for (let c = 0; c < row.length; c++) {
      const h = normHeader(row[c]);
      if (!h) continue;
      if (h.includes("fatura tarihi") || h.includes("invoice date") || h === "tarih") {
        foundDate = c;
      } else if (h.includes("bu tarihte") || h === "at date" || h.includes("vadesi gelmemis")) {
        foundAtDate = c;
      } else if (h === "toplam" || h === "total") {
        foundTotal = c;
      }
    }

    if (foundAtDate !== -1 || foundTotal !== -1) {
      headerIdx = r;
      dateCol = foundDate;
      atDateCol = foundAtDate;
      totalCol = foundTotal;
      // Name column is usually column 0 (or the first column before dateCol/atDateCol)
      nameCol = 0;
      break;
    }
  }

  // Fallback if no explicit header matched: assume col 0=name, col 1=date, col 2=atDate, col 3=total
  if (headerIdx === -1) {
    headerIdx = 0;
    dateCol = 1;
    atDateCol = 2;
    totalCol = 3;
  }

  const headerRow = matrix[headerIdx] || [];
  const bucketCols: Array<{ idx: number; label: string }> = [];
  for (let c = 0; c < headerRow.length; c++) {
    if (c === nameCol || c === dateCol || c === atDateCol || c === totalCol) continue;
    const label = String(headerRow[c] ?? "").trim();
    if (label) {
      bucketCols.push({ idx: c, label });
    }
  }

  let summaryAtDate: number | null = null;
  let summaryTotal: number | null = null;
  const rows: OdooAgingRow[] = [];
  const stamp = Date.now();

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rawName = String(row[nameCol] ?? "").trim();
    if (!rawName) continue;

    const normName = normHeader(rawName);
    const atDateVal = atDateCol !== -1 ? parseTurkishAmount(row[atDateCol]) : 0;
    const totalVal = totalCol !== -1 ? parseTurkishAmount(row[totalCol]) : atDateVal;

    // Detect Odoo summary root row ("Alacak Yaşlandırma", "Borç Yaşlandırma", "Aged Receivable", "Aged Payable", "Toplam")
    if (
      normName === "alacak yaslandirma" ||
      normName === "borc yaslandirma" ||
      normName === "aged receivable" ||
      normName === "aged payable" ||
      normName === "toplam" ||
      normName === "total"
    ) {
      if (summaryAtDate === null) summaryAtDate = atDateVal;
      if (summaryTotal === null) summaryTotal = totalVal;
      continue;
    }

    const invoiceDate =
      dateCol !== -1 && row[dateCol] !== "" && row[dateCol] !== null && row[dateCol] !== undefined
        ? parseExcelDate(row[dateCol])
        : "";

    const buckets: AgingBucketValue[] = bucketCols.map((b) => ({
      label: b.label,
      amount: parseTurkishAmount(row[b.idx]),
    }));

    rows.push({
      id: `aging-${r}-${stamp}`,
      partnerName: rawName,
      invoiceDate,
      atDateAmount: Number.isFinite(atDateVal) ? atDateVal : 0,
      totalAmount: Number.isFinite(totalVal) ? totalVal : 0,
      buckets,
    });
  }

  const computedAtDate = rows.reduce((s, x) => s + x.atDateAmount, 0);
  const computedTotal = rows.reduce((s, x) => s + x.totalAmount, 0);

  return {
    fileName,
    uploadedAt: new Date().toISOString(),
    summaryAtDate: summaryAtDate !== null ? summaryAtDate : computedAtDate,
    summaryTotal: summaryTotal !== null ? summaryTotal : computedTotal,
    bucketHeaders: bucketCols.map((b) => b.label),
    rows,
  };
}

