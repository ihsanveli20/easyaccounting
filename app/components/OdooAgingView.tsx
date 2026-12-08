"use client";

import React, { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  ArrowDownUp,
  Columns2,
  Download,
  FileSpreadsheet,
  Loader2,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  UploadCloud,
  X,
} from "lucide-react";
import { formatCurrency, normalizeForSearch } from "../utils/excel";
import {
  parseOdooAgingExcel,
  type OdooAgingDataset,
  type OdooAgingRow,
} from "../utils/odooAgingParser";

const STORAGE_KEY_RECEIVABLE = "odoo_aging_receivable_v1";
const STORAGE_KEY_PAYABLE = "odoo_aging_payable_v1";

type FilterMode = "all" | "non_zero" | "overdue" | "negative";
type SortMode = "total_desc" | "at_date_desc" | "name_asc";

interface AgingPanelProps {
  kind: "receivable" | "payable";
  title: string;
  subtitle: string;
  dataset: OdooAgingDataset | null;
  globalSearch: string;
  onUploadDataset: (ds: OdooAgingDataset) => void;
  onClearDataset: () => void;
}

function AgingPanel({
  kind,
  title,
  subtitle,
  dataset,
  globalSearch,
  onUploadDataset,
  onClearDataset,
}: AgingPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [sortMode, setSortMode] = useState<SortMode>("total_desc");
  const [page, setPage] = useState(1);
  const [isParsing, setIsParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pageSize = 50;

  const isReceivable = kind === "receivable";
  const accentBorder = isReceivable ? "border-emerald-200" : "border-rose-200";
  const accentHeaderBg = isReceivable
    ? "bg-gradient-to-r from-emerald-50 to-teal-50/60"
    : "bg-gradient-to-r from-rose-50 to-orange-50/60";
  const accentBadge = isReceivable
    ? "bg-emerald-100 text-emerald-800 border-emerald-200"
    : "bg-rose-100 text-rose-800 border-rose-200";
  const accentBtn = isReceivable
    ? "bg-emerald-600 hover:bg-emerald-700"
    : "bg-rose-600 hover:bg-rose-700";

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setIsParsing(true);
    await new Promise((r) => setTimeout(r, 16));
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseOdooAgingExcel(buf, file.name);
      if (parsed.rows.length === 0) {
        setErrorMsg("Excel içinde geçerli cari yaşlandırma satırı bulunamadı.");
        return;
      }
      onUploadDataset(parsed);
      setPage(1);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Excel okunamadı.");
    } finally {
      setIsParsing(false);
    }
  };

  const filteredRows = useMemo(() => {
    if (!dataset) return [];
    const localTerms = normalizeForSearch(searchQuery).split(/\s+/).filter(Boolean);
    const globalTerms = normalizeForSearch(globalSearch).split(/\s+/).filter(Boolean);
    const terms = [...globalTerms, ...localTerms];

    const list = dataset.rows.filter((r) => {
      if (terms.length > 0) {
        const normName = normalizeForSearch(r.partnerName);
        if (!terms.every((t) => normName.includes(t))) return false;
      }
      if (filterMode === "non_zero") {
        return Math.abs(r.totalAmount) > 0.001 || Math.abs(r.atDateAmount) > 0.001;
      }
      if (filterMode === "overdue") {
        return r.atDateAmount > 0.001;
      }
      if (filterMode === "negative") {
        return r.totalAmount < -0.001;
      }
      return true;
    });

    const sorted = [...list];
    if (sortMode === "total_desc") {
      sorted.sort((a, b) => b.totalAmount - a.totalAmount);
    } else if (sortMode === "at_date_desc") {
      sorted.sort((a, b) => b.atDateAmount - a.atDateAmount);
    } else {
      sorted.sort((a, b) => a.partnerName.localeCompare(b.partnerName, "tr"));
    }
    return sorted;
  }, [dataset, searchQuery, globalSearch, filterMode, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage]);

  const filteredStats = useMemo(() => {
    let atDateSum = 0;
    let totalSum = 0;
    let nonZeroCount = 0;
    for (const r of filteredRows) {
      atDateSum += r.atDateAmount;
      totalSum += r.totalAmount;
      if (Math.abs(r.totalAmount) > 0.001 || Math.abs(r.atDateAmount) > 0.001) {
        nonZeroCount++;
      }
    }
    return { atDateSum, totalSum, nonZeroCount };
  }, [filteredRows]);

  const handleExportFiltered = () => {
    if (!dataset || filteredRows.length === 0) return;
    const headers = [
      "Cari / Firma Adı",
      "Fatura Tarihi",
      "Bu Tarihte",
      ...dataset.bucketHeaders,
      "Toplam",
    ];
    const aoa: unknown[][] = [headers];
    for (const r of filteredRows) {
      aoa.push([
        r.partnerName,
        r.invoiceDate || "",
        r.atDateAmount,
        ...r.buckets.map((b) => b.amount),
        r.totalAmount,
      ]);
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isReceivable ? "Alacak_Yaslandirma" : "Borc_Yaslandirma");
    XLSX.writeFile(
      wb,
      `${isReceivable ? "Alacak" : "Borc"}_Yaslandirma_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  return (
    <div className={`bg-white rounded-3xl border ${accentBorder} shadow-sm overflow-hidden flex flex-col`}>
      {/* Panel Header */}
      <div className={`px-5 py-4 border-b ${accentBorder} ${accentHeaderBg} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-2xl border ${accentBadge}`}>
            {isReceivable ? (
              <TrendingUp className="w-5 h-5" />
            ) : (
              <TrendingDown className="w-5 h-5" />
            )}
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900">{title}</h3>
            <p className="text-[11px] text-slate-600">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              void handleFile(e.target.files?.[0] || null);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={isParsing}
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white shadow-xs transition ${accentBtn} disabled:opacity-60`}
          >
            {isParsing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <UploadCloud className="w-3.5 h-3.5" />
            )}
            <span>{dataset ? "Yeni Excel Yükle" : "Excel Yükle"}</span>
          </button>

          {dataset && (
            <>
              <button
                type="button"
                onClick={handleExportFiltered}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                title="Filtrelenmiş listeyi Excel olarak indir"
              >
                <Download className="w-3.5 h-3.5" />
                <span>İndir</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearDataset();
                  setSearchQuery("");
                }}
                className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-rose-50 hover:text-rose-600 text-slate-500"
                title="Yüklü Excel'i temizle"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {!dataset ? (
        <div className="p-6 sm:p-8">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-10 px-4 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 hover:bg-slate-100/80 transition flex flex-col items-center justify-center gap-2 text-center cursor-pointer"
          >
            <FileSpreadsheet className="w-9 h-9 text-slate-400" />
            <div className="text-xs font-black text-slate-800">
              Odoo {title} Excel Dosyasını Yükleyin (.xlsx / .xls / .csv)
            </div>
            <div className="text-[11px] text-slate-500 max-w-sm">
              Odoo&apos;dan dışa aktardığınız &quot;Fatura Tarihi / Bu Tarihte / Toplam&quot; kolonlu
              yaşlandırma Excel&apos;ini doğrudan buraya yükleyebilirsiniz.
            </div>
          </button>
        </div>
      ) : (
        <div className="p-4 sm:p-5 space-y-4 flex-1 flex flex-col">
          {/* File Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
            <span className="font-semibold text-slate-700 truncate max-w-[260px]">
              📄 {dataset.fileName}
            </span>
            <span>
              Yükleme: {new Date(dataset.uploadedAt).toLocaleString("tr-TR")} •{" "}
              <strong>{dataset.rows.length.toLocaleString("tr-TR")}</strong> cari
            </span>
          </div>

          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                Listelenen / Bakiyeli
              </div>
              <div className="text-sm sm:text-base font-black text-slate-900 mt-0.5">
                {filteredRows.length.toLocaleString("tr-TR")}{" "}
                <span className="text-[11px] font-semibold text-slate-500">
                  ({filteredStats.nonZeroCount} bakiyeli)
                </span>
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                Bu Tarihte Toplam
              </div>
              <div className="text-sm sm:text-base font-black text-slate-900 mt-0.5 font-mono">
                {formatCurrency(
                  searchQuery || globalSearch || filterMode !== "all"
                    ? filteredStats.atDateSum
                    : dataset.summaryAtDate
                )}
              </div>
            </div>
            <div className={`col-span-2 sm:col-span-1 p-3 rounded-2xl border ${accentBadge}`}>
              <div className="text-[10px] font-bold uppercase opacity-80">Genel Toplam</div>
              <div className="text-sm sm:text-base font-black mt-0.5 font-mono">
                {formatCurrency(
                  searchQuery || globalSearch || filterMode !== "all"
                    ? filteredStats.totalSum
                    : dataset.summaryTotal
                )}
              </div>
            </div>
          </div>

          {/* Independent Search & Filter Bar */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={`${title} içinde cari / firma ara...`}
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setPage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={filterMode}
              onChange={(e) => {
                setFilterMode(e.target.value as FilterMode);
                setPage(1);
              }}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700"
            >
              <option value="all">Tümü</option>
              <option value="non_zero">Bakiyesi Olanlar (≠ 0)</option>
              <option value="overdue">Bu Tarihte &gt; 0</option>
              <option value="negative">Eksi Bakiye (&lt; 0)</option>
            </select>

            <div className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700">
              <ArrowDownUp className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="bg-transparent focus:outline-none"
              >
                <option value="total_desc">Toplam (Yüksek → Düşük)</option>
                <option value="at_date_desc">Bu Tarihte (Yüksek → Düşük)</option>
                <option value="name_asc">Firma Adı (A → Z)</option>
              </select>
            </div>
          </div>

          {/* Data Table */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden flex-1">
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 sticky top-0 z-10 border-b border-slate-200 text-slate-700 font-bold">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">#</th>
                    <th className="py-2.5 px-3">Cari / Firma Adı</th>
                    <th className="py-2.5 px-2 text-center whitespace-nowrap">Fatura Tarihi</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Bu Tarihte</th>
                    {dataset.bucketHeaders.map((bh) => (
                      <th key={bh} className="py-2.5 px-3 text-right whitespace-nowrap">
                        {bh}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Toplam</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5 + dataset.bucketHeaders.length}
                        className="py-10 text-center text-slate-400"
                      >
                        Arama veya filtreye uygun kayıt bulunamadı.
                      </td>
                    </tr>
                  ) : (
                    pagedRows.map((row: OdooAgingRow, idx) => (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 text-center text-slate-400 font-mono text-[11px]">
                          {(safePage - 1) * pageSize + idx + 1}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-900">
                          {row.partnerName}
                        </td>
                        <td className="py-2 px-2 text-center text-slate-500 font-mono text-[11px]">
                          {row.invoiceDate || "-"}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono font-semibold whitespace-nowrap ${
                            row.atDateAmount > 0
                              ? "text-amber-700"
                              : row.atDateAmount < 0
                                ? "text-sky-700"
                                : "text-slate-400"
                          }`}
                        >
                          {formatCurrency(row.atDateAmount)}
                        </td>
                        {row.buckets.map((b, bIdx) => (
                          <td
                            key={bIdx}
                            className="py-2 px-3 text-right font-mono text-slate-600 whitespace-nowrap"
                          >
                            {formatCurrency(b.amount)}
                          </td>
                        ))}
                        <td
                          className={`py-2 px-3 text-right font-mono font-black whitespace-nowrap ${
                            row.totalAmount > 0
                              ? isReceivable
                                ? "text-emerald-700"
                                : "text-rose-700"
                              : row.totalAmount < 0
                                ? "text-sky-700"
                                : "text-slate-400"
                          }`}
                        >
                          {formatCurrency(row.totalAmount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
              <span>
                Sayfa {safePage} / {totalPages} ({filteredRows.length.toLocaleString("tr-TR")} kayıt)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-slate-300 bg-white disabled:opacity-40 font-bold"
                >
                  Önceki
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 rounded-lg border border-slate-300 bg-white disabled:opacity-40 font-bold"
                >
                  Sonraki
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function OdooAgingView() {
  const [receivable, setReceivable] = useState<OdooAgingDataset | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const rRaw = window.localStorage.getItem(STORAGE_KEY_RECEIVABLE);
      return rRaw ? (JSON.parse(rRaw) as OdooAgingDataset) : null;
    } catch {
      return null;
    }
  });
  const [payable, setPayable] = useState<OdooAgingDataset | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const pRaw = window.localStorage.getItem(STORAGE_KEY_PAYABLE);
      return pRaw ? (JSON.parse(pRaw) as OdooAgingDataset) : null;
    } catch {
      return null;
    }
  });
  const [layoutMode, setLayoutMode] = useState<"split" | "receivable" | "payable">("split");
  const [globalSearch, setGlobalSearch] = useState("");

  const saveReceivable = (ds: OdooAgingDataset | null) => {
    setReceivable(ds);
    try {
      if (ds) window.localStorage.setItem(STORAGE_KEY_RECEIVABLE, JSON.stringify(ds));
      else window.localStorage.removeItem(STORAGE_KEY_RECEIVABLE);
    } catch {
      // ignore quota errors
    }
  };

  const savePayable = (ds: OdooAgingDataset | null) => {
    setPayable(ds);
    try {
      if (ds) window.localStorage.setItem(STORAGE_KEY_PAYABLE, JSON.stringify(ds));
      else window.localStorage.removeItem(STORAGE_KEY_PAYABLE);
    } catch {
      // ignore quota errors
    }
  };

  const netTotal = (receivable?.summaryTotal || 0) - (payable?.summaryTotal || 0);

  return (
    <div className="space-y-5">
      {/* Top Module Bar */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900">
            Odoo Alacak &amp; Borç Yaşlandırma
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Odoo&apos;dan indirdiğiniz Alacak ve Borç Yaşlandırma Excel dosyalarını ayrı ayrı
            yükleyip cari bazında kolayca arayın ve inceleyin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLayoutMode("split")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition ${
              layoutMode === "split"
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>İkisi Birden</span>
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode("receivable")}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition ${
              layoutMode === "receivable"
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            Alacak Yaşlandırma
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode("payable")}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition ${
              layoutMode === "payable"
                ? "bg-rose-600 text-white border-rose-600"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            Borç Yaşlandırma
          </button>
        </div>

        {/* Global Search Bar (searches both Alacak & Borç simultaneously) */}
        <div className="w-full pt-2 border-t border-slate-100">
          <div className="relative">
            <Search className="w-4 h-4 text-indigo-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Ortak Arama: Hem Alacak hem Borç Yaşlandırma bölümünde aynı anda cari / firma ara..."
              className="w-full pl-10 pr-9 py-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/40 focus:bg-white text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                title="Ortak aramayı temizle"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Combined Summary Strip (when at least one Excel is loaded) */}
      {(receivable || payable) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5">
            <div className="text-[10px] font-bold text-emerald-700 uppercase">
              Toplam Alacak (Yaşlandırma)
            </div>
            <div className="text-lg font-black text-emerald-900 font-mono mt-0.5">
              {formatCurrency(receivable?.summaryTotal || 0)}
            </div>
          </div>
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
            <div className="text-[10px] font-bold text-rose-700 uppercase">
              Toplam Borç (Yaşlandırma)
            </div>
            <div className="text-lg font-black text-rose-900 font-mono mt-0.5">
              {formatCurrency(payable?.summaryTotal || 0)}
            </div>
          </div>
          <div className="bg-slate-900 text-white rounded-2xl p-3.5">
            <div className="text-[10px] font-bold text-slate-300 uppercase">
              Net Alacak - Borç Farkı
            </div>
            <div className="text-lg font-black font-mono mt-0.5">
              {formatCurrency(netTotal)}
            </div>
          </div>
        </div>
      )}

      {/* Two Separate Panels (Each with its own Excel upload + search + table) */}
      <div
        className={`grid gap-5 ${
          layoutMode === "split" ? "grid-cols-1 2xl:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {layoutMode !== "payable" && (
          <AgingPanel
            kind="receivable"
            title="Alacak Yaşlandırma"
            subtitle="Müşteri alacak yaşlandırma Excel'i yükleyin ve arayın"
            dataset={receivable}
            globalSearch={globalSearch}
            onUploadDataset={(ds) => saveReceivable(ds)}
            onClearDataset={() => saveReceivable(null)}
          />
        )}

        {layoutMode !== "receivable" && (
          <AgingPanel
            kind="payable"
            title="Borç Yaşlandırma"
            subtitle="Tedarikçi borç yaşlandırma Excel'i yükleyin ve arayın"
            dataset={payable}
            globalSearch={globalSearch}
            onUploadDataset={(ds) => savePayable(ds)}
            onClearDataset={() => savePayable(null)}
          />
        )}
      </div>
    </div>
  );
}
