import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  computeBenchmarkStats,
  computeOverheadPct,
  round3,
} from "../../utils/dbSecurityLabEngine";

export const maxDuration = 60;

function getSupabasePublicClient(accessToken?: string | null) {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    "https://qcndlfastbrezugknkho.supabase.co";
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "sb_publishable_v4dm0IbGdRMmClfmWWm-Rg_tVsDZwSJ";

  return createClient(url, key, {
    auth: { persistSession: false },
    ...(accessToken
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        }
      : {}),
  });
}

function isTableMissing(msg?: string): boolean {
  const l = (msg || "").toLowerCase();
  return (
    l.includes("does not exist") ||
    l.includes("could not find the table") ||
    l.includes("could not find the function") ||
    l.includes("schema cache")
  );
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const supabase = getSupabasePublicClient(token);

  try {
    const [expRes, auditRes, offCountRes, onCountRes, metaRes] = await Promise.all([
      supabase
        .from("lab_experiments")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("lab_audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("lab_grades_rls_off").select("id", { count: "exact", head: true }),
      supabase.from("lab_grades_rls_on").select("id", { count: "exact", head: true }),
      supabase.rpc("lab_inspect_rls_metadata"),
    ]);

    if (expRes.error && isTableMissing(expRes.error.message)) {
      return NextResponse.json({
        success: false,
        tableMissing: true,
        error: expRes.error.message,
      });
    }

    return NextResponse.json({
      success: true,
      tableMissing: false,
      experiments: expRes.data || [],
      auditLogs: auditRes.data || [],
      counts: {
        rlsOff: offCountRes.count || 0,
        rlsOn: onCountRes.count || 0,
      },
      rlsMetadata: metaRes.data || { tables: [], policies: [] },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Laboratuvar verileri yüklenemedi.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    const supabase = getSupabasePublicClient(token);
    const anonClient = getSupabasePublicClient(null);

    const body = await request.json();
    const action = String(body?.action || "");
    const actor = String(body?.actor || "Araştırmacı");

    // Resolve real authenticated UID from JWT if available
    let authUid: string | null = null;
    if (token) {
      const { data: userData } = await supabase.auth.getUser(token);
      authUid = userData?.user?.id || null;
    }
    const primaryUid = authUid || "stu_001";

    if (action === "seed_chunk") {
      const batchSize = Math.min(50000, Math.max(100, Number(body?.batchSize) || 25000));
      const t0 = performance.now();
      const { data, error } = await supabase.rpc("lab_seed_synthetic_grades", {
        batch_size: batchSize,
        primary_uid: primaryUid,
      });
      const elapsed = round3(performance.now() - t0);

      if (error) {
        return NextResponse.json({
          success: false,
          tableMissing: isTableMissing(error.message),
          error: error.message,
        });
      }

      await supabase.from("lab_audit_logs").insert([
        {
          action_type: "SEED_SYNTHETIC_DATA",
          actor,
          dataset_size: Number(data?.total_off || batchSize),
          rls_status: "OFF + ON (Eşit Sentetik Veri)",
          query_result: `+${batchSize} sentetik kayıt üretildi (Toplam: ${data?.total_off || 0})`,
          duration_ms: elapsed,
        },
      ]);

      return NextResponse.json({
        success: true,
        inserted: batchSize,
        totalOff: Number(data?.total_off || 0),
        totalOn: Number(data?.total_on || 0),
        durationMs: elapsed,
      });
    }

    if (action === "clear_data") {
      const t0 = performance.now();
      const { error } = await supabase.rpc("lab_clear_synthetic_grades");
      const elapsed = round3(performance.now() - t0);

      if (error) {
        return NextResponse.json({ success: false, error: error.message });
      }

      await supabase.from("lab_audit_logs").insert([
        {
          action_type: "CLEAR_SYNTHETIC_DATA",
          actor,
          dataset_size: 0,
          rls_status: "OFF + ON",
          query_result: "Sentetik deney tabloları sıfırlandı",
          duration_ms: elapsed,
        },
      ]);

      return NextResponse.json({ success: true, totalOff: 0, totalOn: 0 });
    }

    if (action === "test_rls_isolation") {
      // Compare unfiltered SELECT on RLS OFF vs RLS ON using authenticated JWT vs anon
      const [offRes, onAuthRes, onAnonRes] = await Promise.all([
        supabase
          .from("lab_grades_rls_off")
          .select("id, user_id, course_name, grade", { count: "exact" })
          .limit(8),
        supabase
          .from("lab_grades_rls_on")
          .select("id, user_id, course_name, grade", { count: "exact" })
          .limit(8),
        anonClient
          .from("lab_grades_rls_on")
          .select("id, user_id, course_name, grade", { count: "exact" })
          .limit(8),
      ]);

      await supabase.from("lab_audit_logs").insert([
        {
          action_type: "RLS_ISOLATION_TEST",
          actor,
          rls_status: authUid ? "authenticated JWT" : "anon role",
          query_result: `RLS OFF: ${offRes.count ?? 0} kayıt | RLS ON (Auth): ${onAuthRes.count ?? 0} kayıt | RLS ON (Anon): ${onAnonRes.count ?? 0} kayıt`,
          duration_ms: 0,
        },
      ]);

      return NextResponse.json({
        success: true,
        authRole: authUid ? "authenticated" : "anon",
        authUid,
        rlsOff: {
          count: offRes.count ?? 0,
          sample: offRes.data || [],
          error: offRes.error?.message || null,
        },
        rlsOnAuth: {
          count: onAuthRes.count ?? 0,
          sample: onAuthRes.data || [],
          error: onAuthRes.error?.message || null,
        },
        rlsOnAnon: {
          count: onAnonRes.count ?? 0,
          sample: onAnonRes.data || [],
          error: onAnonRes.error?.message || null,
        },
      });
    }

    if (action === "run_benchmark") {
      if (!authUid) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Gerçek RLS performans ölçümü için Supabase Auth oturumu (authenticated JWT) gereklidir. Lütfen giriş yapmış kullanıcı oturumunuzla tekrar deneyin.",
          },
          { status: 401 }
        );
      }

      const iterations = Math.min(25, Math.max(3, Number(body?.iterations) || 8));
      const warmupRuns = Math.min(5, Math.max(1, Number(body?.warmupRuns) || 2));

      const [{ count: countOff }, { count: countOn }] = await Promise.all([
        supabase.from("lab_grades_rls_off").select("id", { count: "exact", head: true }),
        supabase.from("lab_grades_rls_on").select("id", { count: "exact", head: true }),
      ]);

      const actualDatasetSize = Number(countOff || 0);
      if (actualDatasetSize === 0 || Number(countOn || 0) === 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Deney tablolarında sentetik veri bulunamadı. Önce Sentetik Veri Üretimi bölümünden kayıt oluşturun.",
          },
          { status: 400 }
        );
      }

      // Warmup runs (excluded from measurement)
      for (let w = 0; w < warmupRuns; w++) {
        await supabase
          .from("lab_grades_rls_off")
          .select("id, user_id, course_name, grade")
          .eq("user_id", authUid)
          .limit(250);
        await supabase
          .from("lab_grades_rls_on")
          .select("id, user_id, course_name, grade")
          .eq("user_id", authUid)
          .limit(250);
      }

      const offRuns: number[] = [];
      const onRuns: number[] = [];
      let rowsReturnedOff = 0;
      let rowsReturnedOn = 0;

      // Measured iterations (interleaved OFF / ON to avoid cache-state bias)
      for (let i = 0; i < iterations; i++) {
        const tOff0 = performance.now();
        const offRes = await supabase
          .from("lab_grades_rls_off")
          .select("id, user_id, course_name, grade")
          .eq("user_id", authUid)
          .limit(250);
        const tOff = round3(performance.now() - tOff0);
        if (offRes.error) {
          return NextResponse.json({ success: false, error: offRes.error.message });
        }
        offRuns.push(tOff);
        rowsReturnedOff = offRes.data?.length || 0;

        const tOn0 = performance.now();
        const onRes = await supabase
          .from("lab_grades_rls_on")
          .select("id, user_id, course_name, grade")
          .eq("user_id", authUid)
          .limit(250);
        const tOn = round3(performance.now() - tOn0);
        if (onRes.error) {
          return NextResponse.json({ success: false, error: onRes.error.message });
        }
        onRuns.push(tOn);
        rowsReturnedOn = onRes.data?.length || 0;
      }

      const offStats = computeBenchmarkStats(offRuns);
      const onStats = computeBenchmarkStats(onRuns);
      const overheadPct = computeOverheadPct(offStats.avgMs, onStats.avgMs);
      const envInfo = `Supabase PostgreSQL • Next.js API (${process.env.VERCEL_REGION || "local"}) • Role: authenticated • Index: btree(user_id)`;

      const { data: savedExp, error: saveErr } = await supabase
        .from("lab_experiments")
        .insert([
          {
            dataset_size: actualDatasetSize,
            iterations,
            warmup_runs: warmupRuns,
            rls_off_avg_ms: offStats.avgMs,
            rls_off_min_ms: offStats.minMs,
            rls_off_max_ms: offStats.maxMs,
            rls_off_median_ms: offStats.medianMs,
            rls_off_p95_ms: offStats.p95Ms,
            rls_on_avg_ms: onStats.avgMs,
            rls_on_min_ms: onStats.minMs,
            rls_on_max_ms: onStats.maxMs,
            rls_on_median_ms: onStats.medianMs,
            rls_on_p95_ms: onStats.p95Ms,
            overhead_pct: overheadPct,
            rows_returned_off: rowsReturnedOff,
            rows_returned_on: rowsReturnedOn,
            environment_info: envInfo,
            raw_runs_json: { offRuns, onRuns },
            created_by: actor,
          },
        ])
        .select()
        .single();

      if (saveErr) {
        return NextResponse.json({ success: false, error: saveErr.message });
      }

      await supabase.from("lab_audit_logs").insert([
        {
          action_type: "RUN_RLS_BENCHMARK",
          actor,
          experiment_id: savedExp.id,
          dataset_size: actualDatasetSize,
          rls_status: "OFF vs ON (authenticated JWT)",
          query_result: `OFF: ${offStats.avgMs} ms | ON: ${onStats.avgMs} ms | Overhead: ${overheadPct}%`,
          duration_ms: round3(
            offRuns.reduce((a, b) => a + b, 0) + onRuns.reduce((a, b) => a + b, 0)
          ),
        },
      ]);

      return NextResponse.json({
        success: true,
        experiment: savedExp,
      });
    }

    return NextResponse.json({ success: false, error: "Geçersiz işlem." }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Sunucu hatası.",
      },
      { status: 500 }
    );
  }
}

