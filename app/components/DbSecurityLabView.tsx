"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { renderElementToPdf } from "../utils/pdfGenerator";
import {
  applyKAnonymity,
  SYNTHETIC_PRIVACY_DATASET,
  type LabAuditLogRecord,
  type LabExperimentRecord,
  type RlsPolicyMeta,
  type RlsTableMeta,
} from "../utils/dbSecurityLabEngine";

type LabSubTab =
  | "overview"
  | "rls"
  | "lab"
  | "analytics"
  | "privacy"
  | "audit"
  | "report";

const SUB_TABS: Array<{
  id: LabSubTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Genel Bakış", icon: LayoutDashboard },
  { id: "rls", label: "RLS Yönetimi", icon: ShieldCheck },
  { id: "lab", label: "Deney Laboratuvarı", icon: FlaskConical },
  { id: "analytics", label: "Performans Analizi", icon: BarChart3 },
  { id: "privacy", label: "Veri Gizliliği", icon: Lock },
  { id: "audit", label: "Audit Log", icon: History },
  { id: "report", label: "Araştırma Raporu", icon: FileText },
];

export default function DbSecurityLabView() {
  const { session, profile, user } = useAuth();
  const actorName =
    profile?.full_name || profile?.user_name || user?.email?.split("@")[0] || "Araştırmacı";
  const accessToken = session?.access_token || null;

  const [activeSubTab, setActiveSubTab] = useState<LabSubTab>("overview");
  const [isLoading, setIsLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const [experiments, setExperiments] = useState<LabExperimentRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<LabAuditLogRecord[]>([]);
  const [counts, setCounts] = useState<{ rlsOff: number; rlsOn: number }>({
    rlsOff: 0,
    rlsOn: 0,
  });
  const [rlsTables, setRlsTables] = useState<RlsTableMeta[]>([]);
  const [rlsPolicies, setRlsPolicies] = useState<RlsPolicyMeta[]>([]);

  // RLS Isolation test state
  const [isolationResult, setIsolationResult] = useState<{
    authRole: string;
    authUid: string | null;
    rlsOff: { count: number; sample: Array<Record<string, unknown>>; error: string | null };
    rlsOnAuth: { count: number; sample: Array<Record<string, unknown>>; error: string | null };
    rlsOnAnon: { count: number; sample: Array<Record<string, unknown>>; error: string | null };
  } | null>(null);
  const [isTestingRls, setIsTestingRls] = useState(false);

  // Synthetic Seeding & Benchmark state
  const [isSeeding, setIsSeeding] = useState(false);
  const [seedProgress, setSeedProgress] = useState<string | null>(null);
  const [isRunningBenchmark, setIsRunningBenchmark] = useState(false);
  const [iterations, setIterations] = useState(8);
  const [warmupRuns, setWarmupRuns] = useState(2);
  const [selectedExpId, setSelectedExpId] = useState<string>("");

  // Privacy / k-Anonymity state
  const [kValue, setKValue] = useState<2 | 3 | 5 | 10>(2);
  const [maskIdentifiers, setMaskIdentifiers] = useState(true);

  // Report PDF export
  const reportRef = useRef<HTMLDivElement>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const authHeaders = useMemo((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (accessToken) h["Authorization"] = `Bearer ${accessToken}`;
    return h;
  }, [accessToken]);

  const loadLabState = useCallback(async () => {
    try {
      const res = await fetch("/api/db-security-lab", {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      const data = await res.json();
      if (data?.tableMissing) {
        setTableMissing(true);
      } else if (data?.success) {
        setTableMissing(false);
        setExperiments(data.experiments || []);
        setAuditLogs(data.auditLogs || []);
        setCounts(data.counts || { rlsOff: 0, rlsOn: 0 });
        setRlsTables(data.rlsMetadata?.tables || []);
        setRlsPolicies(data.rlsMetadata?.policies || []);
      }
    } catch {
      setFeedback({ ok: false, msg: "Laboratuvar verileri yüklenemedi." });
    } finally {
      setIsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadLabState();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadLabState]);

  // Seed synthetic records in 50K chunks
  const handleSeedSynthetic = async (targetTotal: number) => {
    setIsSeeding(true);
    setFeedback(null);
    const chunkSize = Math.min(50000, targetTotal);
    const chunks = Math.ceil(targetTotal / chunkSize);

    try {
      for (let i = 0; i < chunks; i++) {
        const remaining = targetTotal - i * chunkSize;
        const batchSize = Math.min(chunkSize, remaining);
        setSeedProgress(
          `${(i * chunkSize).toLocaleString("tr-TR")} / ${targetTotal.toLocaleString("tr-TR")} üretiliyor...`
        );
        const res = await fetch("/api/db-security-lab", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ action: "seed_chunk", actor: actorName, batchSize }),
        });
        const data = await res.json();
        if (!data?.success) {
          setFeedback({ ok: false, msg: data?.error || "Sentetik veri üretilemedi." });
          return;
        }
        setCounts({ rlsOff: data.totalOff, rlsOn: data.totalOn });
      }
      setFeedback({
        ok: true,
        msg: `${targetTotal.toLocaleString("tr-TR")} sentetik kayıt her iki deney tablosuna başarıyla eklendi.`,
      });
      await loadLabState();
    } catch {
      setFeedback({ ok: false, msg: "Veri üretimi sırasında ağ hatası oluştu." });
    } finally {
      setIsSeeding(false);
      setSeedProgress(null);
    }
  };

  const handleClearSynthetic = async () => {
    if (!window.confirm("Deney tablolarındaki (lab_grades_rls_off / on) tüm sentetik veriler temizlensin mi?")) {
      return;
    }
    setIsSeeding(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/db-security-lab", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "clear_data", actor: actorName }),
      });
      const data = await res.json();
      if (data?.success) {
        setCounts({ rlsOff: 0, rlsOn: 0 });
        setFeedback({ ok: true, msg: "Sentetik deney tabloları temizlendi." });
        await loadLabState();
      } else {
        setFeedback({ ok: false, msg: data?.error || "Temizleme başarısız." });
      }
    } finally {
      setIsSeeding(false);
    }
  };

  const handleTestRlsIsolation = async () => {
    setIsTestingRls(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/db-security-lab", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "test_rls_isolation", actor: actorName }),
      });
      const data = await res.json();
      if (data?.success) {
        setIsolationResult(data);
        await loadLabState();
      } else {
        setFeedback({ ok: false, msg: data?.error || "RLS izolasyon testi başarısız." });
      }
    } finally {
      setIsTestingRls(false);
    }
  };

  const handleRunBenchmark = async () => {
    setIsRunningBenchmark(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/db-security-lab", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "run_benchmark",
          actor: actorName,
          iterations,
          warmupRuns,
        }),
      });
      const data = await res.json();
      if (data?.success && data?.experiment) {
        setFeedback({
          ok: true,
          msg: `Deney tamamlandı! RLS OFF: ${data.experiment.rls_off_avg_ms} ms | RLS ON: ${data.experiment.rls_on_avg_ms} ms | Overhead: %${data.experiment.overhead_pct}`,
        });
        setSelectedExpId(data.experiment.id);
        await loadLabState();
      } else {
        setFeedback({ ok: false, msg: data?.error || "Deney çalıştırılamadı." });
      }
    } finally {
      setIsRunningBenchmark(false);
    }
  };

  const handleExportReportPdf = async () => {
    if (!reportRef.current) return;
    setIsExportingPdf(true);
    try {
      const { pdf } = await renderElementToPdf(reportRef.current);
      pdf.save(`Veritabani_Guvenligi_RLS_Arastirma_Raporu_${new Date().toISOString().slice(0, 10)}.pdf`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Aggregated real stats
  const dashboardStats = useMemo(() => {
    const count = experiments.length;
    if (count === 0) {
      return {
        avgOff: 0,
        avgOn: 0,
        avgOverhead: 0,
        bestScenario: null as LabExperimentRecord | null,
      };
    }
    const avgOff =
      experiments.reduce((s, e) => s + Number(e.rls_off_avg_ms), 0) / count;
    const avgOn =
      experiments.reduce((s, e) => s + Number(e.rls_on_avg_ms), 0) / count;
    const avgOverhead =
      experiments.reduce((s, e) => s + Number(e.overhead_pct), 0) / count;
    const bestScenario = [...experiments].sort(
      (a, b) => Number(a.overhead_pct) - Number(b.overhead_pct)
    )[0];
    return {
      avgOff: Math.round(avgOff * 100) / 100,
      avgOn: Math.round(avgOn * 100) / 100,
      avgOverhead: Math.round(avgOverhead * 100) / 100,
      bestScenario,
    };
  }, [experiments]);

  const sortedBySizeAsc = useMemo(() => {
    return [...experiments].sort((a, b) => a.dataset_size - b.dataset_size);
  }, [experiments]);

  const activeExperiment = useMemo(() => {
    if (selectedExpId) {
      const found = experiments.find((e) => e.id === selectedExpId);
      if (found) return found;
    }
    return experiments[0] || null;
  }, [experiments, selectedExpId]);

  const kAnonymityResult = useMemo(
    () => applyKAnonymity(SYNTHETIC_PRIVACY_DATASET, kValue, maskIdentifiers),
    [kValue, maskIdentifiers]
  );

  const rlsOnTableActive = useMemo(() => {
    const t = rlsTables.find((x) => x.table_name === "lab_grades_rls_on");
    return t ? t.rls_enabled : false;
  }, [rlsTables]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-indigo-50 text-indigo-700 border border-indigo-200">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900">
                Veritabanı Güvenliği ve Gizliliği Laboratuvarı
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Supabase PostgreSQL RLS Performans Araştırması • İzole Sentetik Deney Ortamı
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`px-3 py-1.5 rounded-xl font-bold border ${
                accessToken
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {accessToken ? "JWT Rol: authenticated ✓" : "JWT Rol: anon (Oturum Yok)"}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                void loadLabState();
              }}
              className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
              title="Verileri yenile"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
          {SUB_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeSubTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tableMissing && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-xs text-amber-950 space-y-1.5">
          <div className="font-black flex items-center gap-2">
            <Database className="w-4 h-4 text-amber-700" />
            <span>Laboratuvar Tabloları Henüz Kurulmadı</span>
          </div>
          <p>
            Supabase SQL Editor&apos;de{" "}
            <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono">
              data/db_security_lab_schema.sql
            </code>{" "}
            dosyasını çalıştırıp ardından yukarıdaki yenile butonuna basın. Bu işlem mevcut üretim
            tablolarına dokunmaz.
          </p>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* 1. GENEL BAKIŞ DASHBOARD                                          */}
      {/* ================================================================= */}
      {activeSubTab === "overview" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                Sentetik Kayıt (OFF / ON)
              </div>
              <div className="text-lg font-black text-slate-900 mt-1 font-mono">
                {counts.rlsOff.toLocaleString("tr-TR")}
              </div>
              <div className="text-[11px] text-slate-500">
                RLS ON: {counts.rlsOn.toLocaleString("tr-TR")}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                Gerçek Deney Sayısı
              </div>
              <div className="text-lg font-black text-indigo-700 mt-1 font-mono">
                {experiments.length}
              </div>
              <div className="text-[11px] text-slate-500">Kaydedilmiş ölçüm</div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                RLS Durumu (lab_grades_rls_on)
              </div>
              <div
                className={`text-lg font-black mt-1 ${
                  rlsOnTableActive ? "text-emerald-600" : "text-amber-600"
                }`}
              >
                {rlsOnTableActive ? "AKTİF ✓" : "PASİF / BEKLİYOR"}
              </div>
              <div className="text-[11px] text-slate-500">
                {rlsPolicies.length} policy tanımlı
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                Ort. Sorgu (OFF / ON)
              </div>
              <div className="text-base font-black text-slate-900 mt-1 font-mono">
                {experiments.length > 0
                  ? `${dashboardStats.avgOff} / ${dashboardStats.avgOn} ms`
                  : "Ölçüm yok"}
              </div>
              <div className="text-[11px] text-slate-500">Gerçek ölçümler</div>
            </div>

            <div className="col-span-2 lg:col-span-1 bg-slate-900 text-white rounded-2xl p-4">
              <div className="text-[10px] font-bold text-slate-300 uppercase">
                Ort. RLS Maliyeti (Overhead)
              </div>
              <div className="text-lg font-black mt-1 font-mono">
                {experiments.length > 0 ? `%${dashboardStats.avgOverhead}` : "-"}
              </div>
              <div className="text-[11px] text-slate-300 truncate">
                {dashboardStats.bestScenario
                  ? `En iyi: ${dashboardStats.bestScenario.dataset_size.toLocaleString("tr-TR")} (%${dashboardStats.bestScenario.overhead_pct})`
                  : "Henüz deney yok"}
              </div>
            </div>
          </div>

          {experiments.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
              <FlaskConical className="w-10 h-10 text-indigo-400 mx-auto" />
              <h3 className="text-sm font-black text-slate-900">
                Henüz Gerçek Performans Ölçümü Yapılmadı
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Dashboard yalnızca gerçek deney ölçümlerini gösterir. Başlamak için{" "}
                <strong>Deney Laboratuvarı</strong> sekmesinden sentetik veri üretip RLS OFF vs
                RLS ON testini çalıştırın.
              </p>
              <button
                type="button"
                onClick={() => setActiveSubTab("lab")}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
              >
                Deney Laboratuvarına Git →
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Bar Chart: RLS OFF vs ON */}
              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-xs font-black uppercase text-slate-700">
                  RLS Açık / Kapalı Sorgu Süreleri (ms)
                </h3>
                <div className="space-y-3">
                  {sortedBySizeAsc.slice(0, 6).map((e) => {
                    const maxVal = Math.max(
                      Number(e.rls_off_avg_ms),
                      Number(e.rls_on_avg_ms),
                      1
                    );
                    return (
                      <div key={e.id} className="space-y-1 text-xs">
                        <div className="flex justify-between font-bold text-slate-700">
                          <span>{e.dataset_size.toLocaleString("tr-TR")} kayıt</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            Overhead: %{e.overhead_pct}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-16 text-[10px] font-bold text-slate-500">RLS OFF</span>
                          <div className="flex-1 bg-slate-100 rounded-full h-3 overflow-hidden">
                            <div
                              className="bg-sky-500 h-full rounded-full"
                              style={{ width: `${(Number(e.rls_off_avg_ms) / maxVal) * 100}%` }}
                            />
                          </div>
                          <span className="w-16 text-right font-mono text-[11px]">
                            {e.rls_off_avg_ms} ms
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-16 text-[10px] font-bold text-emerald-700">RLS ON</span>
                          <div className="flex-1 bg-slate-100 rounded-full h-3 overflow-hidden">
                            <div
                              className="bg-emerald-500 h-full rounded-full"
                              style={{ width: `${(Number(e.rls_on_avg_ms) / maxVal) * 100}%` }}
                            />
                          </div>
                          <span className="w-16 text-right font-mono text-[11px]">
                            {e.rls_on_avg_ms} ms
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Recent Experiments */}
              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-xs font-black uppercase text-slate-700">
                  Son Gerçekleştirilen Deneyler
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {experiments.slice(0, 6).map((e) => (
                    <div key={e.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          {e.dataset_size.toLocaleString("tr-TR")} Kayıt ({e.iterations} tekrar)
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(e.created_at).toLocaleString("tr-TR")} • {e.created_by}
                        </div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="font-bold text-slate-900">
                          {e.rls_off_avg_ms} → {e.rls_on_avg_ms} ms
                        </div>
                        <div className="text-[11px] text-indigo-600 font-bold">
                          Overhead: %{e.overhead_pct}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. RLS YÖNETİMİ                                                   */}
      {/* ================================================================= */}
      {activeSubTab === "rls" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Tables & RLS Status */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-black text-slate-900">
                Laboratuvar Tabloları ve RLS Durumu (pg_tables)
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {rlsTables.map((t) => (
                  <div key={t.table_name} className="py-2.5 flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-800">{t.table_name}</span>
                    {t.rls_enabled ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                        <Lock className="w-3 h-3" /> RLS AÇIK
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[11px]">
                        <Unlock className="w-3 h-3" /> RLS KAPALI
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Defined Policies */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-black text-slate-900">
                Tanımlı RLS Politikaları (pg_policies)
              </h3>
              <div className="space-y-2.5 text-xs max-h-72 overflow-y-auto">
                {rlsPolicies.map((p, idx) => (
                  <div
                    key={`${p.table_name}-${p.policy_name}-${idx}`}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-indigo-700">{p.policy_name}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-mono text-[10px] font-bold">
                        {p.cmd} • {p.table_name}
                      </span>
                    </div>
                    {p.qual && (
                      <div className="font-mono text-[11px] text-slate-600 break-all">
                        USING: {p.qual}
                      </div>
                    )}
                    {p.with_check && (
                      <div className="font-mono text-[11px] text-slate-600 break-all">
                        WITH CHECK: {p.with_check}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Live User Row Isolation Test */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Canlı Kullanıcı Bazlı Satır Erişim Testi (RLS OFF vs RLS ON)
                </h3>
                <p className="text-xs text-slate-500">
                  Aynı filtresiz SELECT sorgusunu hem RLS kapalı hem RLS açık tabloya göndererek
                  satır bazlı izolasyonu canlı test edin.
                </p>
              </div>
              <button
                type="button"
                disabled={isTestingRls}
                onClick={() => void handleTestRlsIsolation()}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
              >
                {isTestingRls ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Erişim Testini Çalıştır</span>
              </button>
            </div>

            {isolationResult && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/50 space-y-2">
                  <div className="font-black text-rose-900">
                    1. RLS KAPALI (lab_grades_rls_off)
                  </div>
                  <div className="font-mono font-bold text-rose-700">
                    Dönen Kayıt: {isolationResult.rlsOff.count.toLocaleString("tr-TR")}
                  </div>
                  <p className="text-[11px] text-rose-800">
                    RLS kapalı olduğu için başka kullanıcılara ait tüm kayıtlar da okunabiliyor.
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 space-y-2">
                  <div className="font-black text-emerald-900">
                    2. RLS AÇIK — Authenticated JWT
                  </div>
                  <div className="font-mono font-bold text-emerald-700">
                    Dönen Kayıt: {isolationResult.rlsOnAuth.count.toLocaleString("tr-TR")}
                  </div>
                  <p className="text-[11px] text-emerald-800">
                    PostgreSQL yalnızca <code className="font-mono">auth.uid()</code> ile eşleşen
                    kayıtları döndürür.
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
                  <div className="font-black text-slate-900">3. RLS AÇIK — Anon (Yetkisiz)</div>
                  <div className="font-mono font-bold text-slate-700">
                    Dönen Kayıt: {isolationResult.rlsOnAnon.count.toLocaleString("tr-TR")}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    JWT olmadan anon rolü <code className="font-mono">lab_grades_rls_on</code>{" "}
                    tablosunda hiçbir kayda erişemez.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3. DENEY LABORATUVARI                                             */}
      {/* ================================================================= */}
      {activeSubTab === "lab" && (
        <div className="space-y-5">
          {/* Synthetic Data Generator */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  1. Sentetik Veri Üretimi (lab_grades_rls_off &amp; lab_grades_rls_on)
                </h3>
                <p className="text-xs text-slate-500">
                  Her iki tabloya da birebir aynı şema, B-Tree indeks ve sentetik veri üretilir.
                </p>
              </div>
              <div className="text-xs font-mono font-bold text-slate-700 bg-slate-100 px-3 py-1.5 rounded-xl">
                Mevcut: {counts.rlsOff.toLocaleString("tr-TR")} kayıt
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
              <span>
                <strong>Supabase Plan Limiti Uyarısı:</strong> Ücretsiz planda 500 MB depolama
                limiti vardır. 100.000 kayıt yaklaşık ~15 MB yer kaplar (iki tablo toplam ~30 MB).
                500K ve 1M deneylerinden sonra tabloyu temizlemeniz önerilir.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[10000, 100000, 500000, 1000000].map((size) => (
                <button
                  key={size}
                  type="button"
                  disabled={isSeeding}
                  onClick={() => void handleSeedSynthetic(size)}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
                >
                  +{size.toLocaleString("tr-TR")} Kayıt Üret
                </button>
              ))}
              <button
                type="button"
                disabled={isSeeding || counts.rlsOff === 0}
                onClick={() => void handleClearSynthetic()}
                className="px-3.5 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Tabloları Temizle</span>
              </button>
              {isSeeding && seedProgress && (
                <span className="text-xs font-bold text-indigo-700 inline-flex items-center gap-1.5 ml-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {seedProgress}
                </span>
              )}
            </div>
          </div>

          {/* Benchmark Runner */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-black text-slate-900">
                2. RLS OFF vs RLS ON Performans Deneyi Çalıştır
              </h3>
              <p className="text-xs text-slate-500">
                Sorgular gerçek <code className="font-mono">authenticated</code> JWT bağlamı ile
                çalıştırılır (Service Role Key kullanılmaz). Isınma sorguları ölçüme dahil edilmez.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Ölçüm Tekrar Sayısı
                </label>
                <input
                  type="number"
                  min={3}
                  max={25}
                  value={iterations}
                  onChange={(e) => setIterations(Number(e.target.value) || 8)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Isınma Sorgusu (Hariç)
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={warmupRuns}
                  onChange={(e) => setWarmupRuns(Number(e.target.value) || 2)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={isRunningBenchmark || counts.rlsOff === 0}
                  onClick={() => void handleRunBenchmark()}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold inline-flex items-center justify-center gap-2"
                >
                  {isRunningBenchmark ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Activity className="w-4 h-4" />
                  )}
                  <span>
                    {isRunningBenchmark
                      ? "Deney Çalışıyor..."
                      : "Gerçek Performans Deneyini Başlat"}
                  </span>
                </button>
              </div>
            </div>

            {activeExperiment && (
              <div className="border border-slate-200 rounded-2xl overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-black text-slate-800 flex flex-wrap justify-between gap-2">
                  <span>
                    Son Deney Özeti — {activeExperiment.dataset_size.toLocaleString("tr-TR")} Kayıt
                  </span>
                  <span className="text-indigo-700 font-mono">
                    Overhead: %{activeExperiment.overhead_pct}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 p-4 font-mono">
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans font-bold">
                      RLS OFF Ort.
                    </div>
                    <div className="font-black text-sky-700">
                      {activeExperiment.rls_off_avg_ms} ms
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans font-bold">
                      RLS ON Ort.
                    </div>
                    <div className="font-black text-emerald-700">
                      {activeExperiment.rls_on_avg_ms} ms
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans font-bold">
                      Medyan (OFF/ON)
                    </div>
                    <div className="font-bold">
                      {activeExperiment.rls_off_median_ms} / {activeExperiment.rls_on_median_ms}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans font-bold">
                      P95 (OFF/ON)
                    </div>
                    <div className="font-bold">
                      {activeExperiment.rls_off_p95_ms} / {activeExperiment.rls_on_p95_ms}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans font-bold">
                      Min / Max (ON)
                    </div>
                    <div className="font-bold">
                      {activeExperiment.rls_on_min_ms} / {activeExperiment.rls_on_max_ms}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-sans font-bold">
                      Dönen Satır
                    </div>
                    <div className="font-bold">
                      {activeExperiment.rows_returned_off} / {activeExperiment.rows_returned_on}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 4. PERFORMANS ANALİZİ                                             */}
      {/* ================================================================= */}
      {activeSubTab === "analytics" && (
        <div className="space-y-5">
          {experiments.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-xs text-slate-500">
              Performans analizi için önce Deney Laboratuvarından en az 1 deney çalıştırın.
            </div>
          ) : (
            <>
              {/* Comparison Table */}
              <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 font-black text-xs text-slate-800">
                  Veri Büyüklüğüne Göre Gerçek Ölçüm Karşılaştırma Tablosu
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="py-2.5 px-4">Veri Sayısı</th>
                        <th className="py-2.5 px-4 text-right">RLS OFF (Ort.)</th>
                        <th className="py-2.5 px-4 text-right">RLS ON (Ort.)</th>
                        <th className="py-2.5 px-4 text-right">Medyan (OFF / ON)</th>
                        <th className="py-2.5 px-4 text-right">P95 (OFF / ON)</th>
                        <th className="py-2.5 px-4 text-right">Fark</th>
                        <th className="py-2.5 px-4 text-right">Overhead</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {sortedBySizeAsc.map((e) => {
                        const diff =
                          Math.round((Number(e.rls_on_avg_ms) - Number(e.rls_off_avg_ms)) * 100) /
                          100;
                        return (
                          <tr
                            key={e.id}
                            onClick={() => setSelectedExpId(e.id)}
                            className={`cursor-pointer hover:bg-indigo-50/40 ${
                              activeExperiment?.id === e.id ? "bg-indigo-50/60" : ""
                            }`}
                          >
                            <td className="py-2.5 px-4 font-sans font-bold text-slate-900">
                              {e.dataset_size.toLocaleString("tr-TR")} kayıt
                            </td>
                            <td className="py-2.5 px-4 text-right text-sky-700 font-bold">
                              {e.rls_off_avg_ms} ms
                            </td>
                            <td className="py-2.5 px-4 text-right text-emerald-700 font-bold">
                              {e.rls_on_avg_ms} ms
                            </td>
                            <td className="py-2.5 px-4 text-right text-slate-600">
                              {e.rls_off_median_ms} / {e.rls_on_median_ms}
                            </td>
                            <td className="py-2.5 px-4 text-right text-slate-600">
                              {e.rls_off_p95_ms} / {e.rls_on_p95_ms}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {diff >= 0 ? `+${diff}` : diff} ms
                            </td>
                            <td className="py-2.5 px-4 text-right font-black text-indigo-700">
                              %{e.overhead_pct}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Run-by-run distribution for selected experiment */}
              {activeExperiment?.raw_runs_json?.offRuns && (
                <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                  <h3 className="text-xs font-black uppercase text-slate-700">
                    Test Tekrarları Dağılımı ({activeExperiment.dataset_size.toLocaleString("tr-TR")}{" "}
                    kayıt)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                    <div>
                      <div className="font-sans font-bold text-sky-700 mb-1">
                        RLS OFF Tekrarları (ms)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {activeExperiment.raw_runs_json.offRuns.map((v, i) => (
                          <span
                            key={i}
                            className="px-2 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800"
                          >
                            #{i + 1}: {v}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans font-bold text-emerald-700 mb-1">
                        RLS ON Tekrarları (ms)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(activeExperiment.raw_runs_json.onRuns || []).map((v, i) => (
                          <span
                            key={i}
                            className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800"
                          >
                            #{i + 1}: {v}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 5. VERİ GİZLİLİĞİ (k-ANONYMITY & MASKING)                         */}
      {/* ================================================================= */}
      {activeSubTab === "privacy" && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Veri Gizliliği &amp; k-Anonymity Laboratuvarı
                </h3>
                <p className="text-xs text-slate-500">
                  Personal Identifiers, Quasi-Identifiers ve Sensitive Attributes kavramlarını
                  k=2, 3, 5, 10 genelleme seviyeleriyle karşılaştırın.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {([2, 3, 5, 10] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKValue(k)}
                    className={`px-3 py-1.5 rounded-xl font-black border ${
                      kValue === k
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-700 border-slate-300"
                    }`}
                  >
                    k = {k}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setMaskIdentifiers((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
                >
                  {maskIdentifiers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>Maskeleme: {maskIdentifiers ? "Açık" : "Kapalı"}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] font-bold text-slate-500 uppercase">
                  Eşdeğerlik Sınıfı
                </div>
                <div className="text-base font-black text-slate-900 mt-0.5 font-mono">
                  {kAnonymityResult.equivalenceClassCount} grup (Min: {kAnonymityResult.minClassSize})
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] font-bold text-slate-500 uppercase">
                  k-Anonymity Durumu
                </div>
                <div
                  className={`text-base font-black mt-0.5 ${
                    kAnonymityResult.satisfiedK ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {kAnonymityResult.satisfiedK ? `Sağlandı (k≥${kValue}) ✓` : "Sağlanmadı"}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                <div className="text-[10px] font-bold text-amber-800 uppercase">Bilgi Kaybı</div>
                <div className="text-base font-black text-amber-900 mt-0.5 font-mono">
                  %{kAnonymityResult.informationLossPct}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-bold text-emerald-800 uppercase">Veri Faydası</div>
                <div className="text-base font-black text-emerald-900 mt-0.5 font-mono">
                  %{kAnonymityResult.dataUtilityPct}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 text-[11px]">
              {/* Before */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-3.5 py-2 bg-rose-50 border-b border-rose-200 font-black text-rose-900">
                  Anonimleştirme Öncesi Ham Veri
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="p-2">Ad Soyad (PI)</th>
                        <th className="p-2">Yaş (QI)</th>
                        <th className="p-2">Şehir (QI)</th>
                        <th className="p-2">Not (SA)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {SYNTHETIC_PRIVACY_DATASET.map((r) => (
                        <tr key={r.id}>
                          <td className="p-2 font-semibold">{r.fullName}</td>
                          <td className="p-2 font-mono">{r.age}</td>
                          <td className="p-2">{r.city}</td>
                          <td className="p-2 font-mono font-bold">{r.grade}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* After */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-3.5 py-2 bg-emerald-50 border-b border-emerald-200 font-black text-emerald-900">
                  Anonimleştirme Sonrası (k = {kValue})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="p-2">Sınıf</th>
                        <th className="p-2">Maskeli Kimlik</th>
                        <th className="p-2">Yaş Aralığı</th>
                        <th className="p-2">Bölge</th>
                        <th className="p-2">Not</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {kAnonymityResult.records.map((r) => (
                        <tr key={r.id}>
                          <td className="p-2 font-mono font-bold text-indigo-700">
                            {r.equivalenceClassId} ({r.classSize})
                          </td>
                          <td className="p-2 font-mono">{r.maskedName}</td>
                          <td className="p-2 font-mono">{r.ageRange}</td>
                          <td className="p-2">{r.regionGroup}</td>
                          <td className="p-2 font-mono font-bold">{r.grade}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 6. AUDIT LOG                                                      */}
      {/* ================================================================= */}
      {activeSubTab === "audit" && (
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-black text-slate-900">
              Laboratuvar Audit Log Kayıtları (Değiştirilemez)
            </span>
            <span className="text-slate-500">{auditLogs.length} kayıt</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <tr>
                  <th className="py-2.5 px-4">Tarih / Saat</th>
                  <th className="py-2.5 px-4">İşlem Türü</th>
                  <th className="py-2.5 px-4">Kullanıcı</th>
                  <th className="py-2.5 px-4">Veri Büyüklüğü</th>
                  <th className="py-2.5 px-4">RLS Durumu</th>
                  <th className="py-2.5 px-4">Sorgu Sonucu</th>
                  <th className="py-2.5 px-4 text-right">Süre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      Henüz audit kaydı bulunmuyor.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="py-2 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(l.created_at).toLocaleString("tr-TR")}
                      </td>
                      <td className="py-2 px-4 font-mono font-bold text-indigo-700">
                        {l.action_type}
                      </td>
                      <td className="py-2 px-4 font-semibold">{l.actor}</td>
                      <td className="py-2 px-4 font-mono">
                        {l.dataset_size ? l.dataset_size.toLocaleString("tr-TR") : "-"}
                      </td>
                      <td className="py-2 px-4 text-slate-600">{l.rls_status || "-"}</td>
                      <td className="py-2 px-4 text-slate-700">{l.query_result || "-"}</td>
                      <td className="py-2 px-4 text-right font-mono">
                        {l.duration_ms ? `${l.duration_ms} ms` : "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 7. ARAŞTIRMA RAPORU (PDF EXPORT)                                  */}
      {/* ================================================================= */}
      {activeSubTab === "report" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => void handleExportReportPdf()}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {isExportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>Araştırma Raporunu PDF İndir</span>
            </button>
          </div>

          <div
            ref={reportRef}
            className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 space-y-5 text-xs leading-relaxed text-slate-800"
          >
            <div className="border-b-2 border-slate-900 pb-4">
              <div className="text-[11px] font-bold uppercase text-indigo-700">
                Veritabanı Güvenliği ve Gizliliği • Akademik Dönem Projesi
              </div>
              <h1 className="text-xl font-black text-slate-900 mt-1">
                1. Araştırma Başlığı: Supabase PostgreSQL Ortamında Row-Level Security (RLS)
                Kullanımının Farklı Veri Büyüklüklerinde Sorgu Performansına Etkisi
              </h1>
              <div className="text-[11px] text-slate-500 mt-1">
                Hazırlayan: {actorName} • Tarih: {new Date().toLocaleDateString("tr-TR")}
              </div>
            </div>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">2. Özet (Abstract)</h2>
              <p>
                Bu çalışmada bulut tabanlı PostgreSQL (Supabase) üzerinde satır düzeyinde erişim
                denetimi sağlayan Row-Level Security (RLS) mekanizmasının sorgu gecikmesi üzerindeki
                maliyeti incelenmiştir. Eşdeğer indeksli sentetik veri tabloları üzerinde RLS kapalı
                ve RLS açık senaryoları gerçek <code className="font-mono">authenticated</code> JWT
                bağlamında çalıştırılarak ölçülmüştür.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">3. Giriş (Introduction)</h2>
              <p>
                Çok kiracılı (multi-tenant) web uygulamalarında kullanıcıların yalnızca kendi
                kayıtlarına erişebilmesi için uygulama katmanı yerine doğrudan veritabanı motoru
                düzeyinde politika uygulamak yaygınlaşmıştır.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">4. Problem Tanımı</h2>
              <p>
                RLS politikaları her sorgu yürütme planına ek koşul enjekte ettiğinden, veri hacmi
                büyüdükçe ortalama, medyan ve P95 sorgu sürelerinde ek gecikme (overhead) oluşturup
                oluşturmadığının deneysel olarak ölçülmesi gerekmektedir.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">
                5. Araştırma Sorusu (Research Question)
              </h2>
              <p className="font-semibold">
                &quot;Supabase PostgreSQL ortamında Row-Level Security (RLS) kullanımının farklı veri
                büyüklüklerinde sorgu performansına etkisi nedir?&quot;
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">
                6. Literatür Özeti (Related Work)
              </h2>
              <p>
                PostgreSQL resmi dokümantasyonunda Row Security Policies mekanizmasının sorgu
                planlayıcısına ek <code className="font-mono">WHERE</code> yüklemleri eklediği ve
                uygun B-Tree indeksler olmadan tam tablo taramasına yol açabileceği belirtilmiştir.
                Veri gizliliği boyutunda ise Sweeney (2002) tarafından önerilen k-Anonymity modeli
                kimliksizleştirme ile veri faydası arasındaki dengeyi nicelleştirir.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">7. Yöntem (Methodology)</h2>
              <p>
                Her veri büyüklüğünde eşdeğer şema ve <code className="font-mono">user_id</code>{" "}
                B-Tree indeksine sahip iki izole tablo (<code className="font-mono">lab_grades_rls_off</code>{" "}
                ve <code className="font-mono">lab_grades_rls_on</code>) oluşturulmuştur. Isınma
                sorguları dışarıda bırakılarak ardışık tekrarlar ölçülmüştür.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">8. Deney Ortamı</h2>
              <p>
                Platform: Next.js + Vercel + Supabase PostgreSQL • Rol:{" "}
                <code className="font-mono">authenticated</code> (Service Role Key hariç tutuldu) •
                Mevcut sentetik kayıt: {counts.rlsOff.toLocaleString("tr-TR")}.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-black text-sm text-slate-900">
                9. Deney Sonuçları (Results) &amp; 10. Tablolar
              </h2>
              {experiments.length === 0 ? (
                <p className="italic text-slate-500">
                  Henüz gerçek deney kaydı bulunmamaktadır. Deney Laboratuvarı sekmesinden test
                  çalıştırıldığında ölçüm tablosu otomatik doldurulacaktır.
                </p>
              ) : (
                <table className="w-full text-left border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="border border-slate-300 p-2">Veri Büyüklüğü</th>
                      <th className="border border-slate-300 p-2 text-right">RLS OFF (ms)</th>
                      <th className="border border-slate-300 p-2 text-right">RLS ON (ms)</th>
                      <th className="border border-slate-300 p-2 text-right">P95 ON (ms)</th>
                      <th className="border border-slate-300 p-2 text-right">Overhead (%)</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {sortedBySizeAsc.map((e) => (
                      <tr key={e.id}>
                        <td className="border border-slate-300 p-2 font-sans font-bold">
                          {e.dataset_size.toLocaleString("tr-TR")}
                        </td>
                        <td className="border border-slate-300 p-2 text-right">
                          {e.rls_off_avg_ms}
                        </td>
                        <td className="border border-slate-300 p-2 text-right">
                          {e.rls_on_avg_ms}
                        </td>
                        <td className="border border-slate-300 p-2 text-right">
                          {e.rls_on_p95_ms}
                        </td>
                        <td className="border border-slate-300 p-2 text-right font-bold">
                          %{e.overhead_pct}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">11. Tartışma (Discussion)</h2>
              <p>
                Politika sütunu (<code className="font-mono">user_id</code>) indekslendiğinde
                PostgreSQL sorgu planlayıcısı RLS koşulunu indeks taramasıyla birleştirebilir. Buna
                karşın ağ gecikmesi ve politika değerlendirme maliyeti tekrarlı ölçümlerde P95
                değerinde gözlemlenebilir.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">12. Sonuç (Conclusion)</h2>
              <p>
                Uygun indeksleme ile birlikte RLS, satır düzeyinde güçlü izolasyon sağlarken üretim
                sistemleri için kabul edilebilir bir performans maliyeti sunmaktadır.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">13. Sınırlılıklar (Limitations)</h2>
              <p>
                Ölçümler HTTP/PostgREST üzerinden yapıldığı için ağ gecikmesi toplam süreye dahildir;
                ayrıca sentetik tek-tablo <code className="font-mono">SELECT</code> sorguları
                karmaşık <code className="font-mono">JOIN</code> politikalarını temsil etmez.
              </p>
            </section>

            <section className="space-y-1">
              <h2 className="font-black text-sm text-slate-900">14. Kaynakça (References)</h2>
              <ul className="list-disc list-inside space-y-0.5 text-[11px] text-slate-700">
                <li>
                  PostgreSQL Global Development Group. Row Security Policies — PostgreSQL Official
                  Documentation.
                </li>
                <li>
                  Supabase Documentation. Row Level Security (RLS) &amp; Performance Best Practices.
                </li>
                <li>
                  Sweeney, L. (2002). k-Anonymity: A Model for Protecting Privacy. International
                  Journal of Uncertainty, Fuzziness and Knowledge-Based Systems, 10(5), 557–570.
                </li>
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
