export interface BenchmarkStats {
  avgMs: number;
  minMs: number;
  maxMs: number;
  medianMs: number;
  p95Ms: number;
}

export interface LabExperimentRecord {
  id: string;
  dataset_size: number;
  iterations: number;
  warmup_runs: number;
  rls_off_avg_ms: number;
  rls_off_min_ms: number;
  rls_off_max_ms: number;
  rls_off_median_ms: number;
  rls_off_p95_ms: number;
  rls_on_avg_ms: number;
  rls_on_min_ms: number;
  rls_on_max_ms: number;
  rls_on_median_ms: number;
  rls_on_p95_ms: number;
  overhead_pct: number;
  rows_returned_off: number;
  rows_returned_on: number;
  environment_info?: string | null;
  raw_runs_json?: {
    offRuns?: number[];
    onRuns?: number[];
  };
  created_by: string;
  created_at: string;
}

export interface LabAuditLogRecord {
  id: string;
  action_type: string;
  actor: string;
  experiment_id?: string | null;
  dataset_size?: number | null;
  rls_status?: string | null;
  query_result?: string | null;
  duration_ms?: number | null;
  created_at: string;
}

export interface RlsTableMeta {
  table_name: string;
  rls_enabled: boolean;
}

export interface RlsPolicyMeta {
  table_name: string;
  policy_name: string;
  cmd: string;
  roles: string[];
  qual: string | null;
  with_check: string | null;
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function computeBenchmarkStats(samples: number[]): BenchmarkStats {
  if (samples.length === 0) {
    return { avgMs: 0, minMs: 0, maxMs: 0, medianMs: 0, p95Ms: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid];
  const p95Idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);

  return {
    avgMs: round3(sum / sorted.length),
    minMs: round3(sorted[0]),
    maxMs: round3(sorted[sorted.length - 1]),
    medianMs: round3(median),
    p95Ms: round3(sorted[p95Idx]),
  };
}

export function computeOverheadPct(rlsOffAvg: number, rlsOnAvg: number): number {
  if (rlsOffAvg <= 0) return 0;
  return Math.round(((rlsOnAvg - rlsOffAvg) / rlsOffAvg) * 10000) / 100;
}

// ============================================================================
// VERİ GİZLİLİĞİ & k-ANONYMITY MOTORU (Sentetik Veri Kümesi)
// ============================================================================

export interface PrivacyRecord {
  id: number;
  fullName: string; // Personal Identifier
  tcNo: string; // Personal Identifier
  age: number; // Quasi-Identifier
  city: string; // Quasi-Identifier
  postalCode: string; // Quasi-Identifier
  grade: number; // Sensitive Attribute
  scholarshipStatus: string; // Sensitive Attribute
}

export interface AnonymizedRecord {
  id: number;
  maskedName: string;
  maskedTc: string;
  ageRange: string;
  regionGroup: string;
  postalGroup: string;
  grade: number;
  scholarshipStatus: string;
  equivalenceClassId: string;
  classSize: number;
}

export interface KAnonymityResult {
  k: number;
  records: AnonymizedRecord[];
  equivalenceClassCount: number;
  minClassSize: number;
  satisfiedK: boolean;
  informationLossPct: number;
  dataUtilityPct: number;
}

export const SYNTHETIC_PRIVACY_DATASET: PrivacyRecord[] = [
  { id: 1, fullName: "Ahmet Yılmaz", tcNo: "14285930112", age: 21, city: "İstanbul - Kadıköy", postalCode: "34710", grade: 88, scholarshipStatus: "Tam Burslu" },
  { id: 2, fullName: "Ayşe Demir", tcNo: "28491038244", age: 22, city: "İstanbul - Üsküdar", postalCode: "34664", grade: 92, scholarshipStatus: "Tam Burslu" },
  { id: 3, fullName: "Mehmet Kaya", tcNo: "39104827156", age: 23, city: "İstanbul - Beşiktaş", postalCode: "34353", grade: 74, scholarshipStatus: "Kısmi Burslu" },
  { id: 4, fullName: "Zeynep Şahin", tcNo: "48291048290", age: 24, city: "İstanbul - Şişli", postalCode: "34381", grade: 81, scholarshipStatus: "Burssuz" },
  { id: 5, fullName: "Caner Öztürk", tcNo: "57392019482", age: 26, city: "Ankara - Çankaya", postalCode: "06680", grade: 69, scholarshipStatus: "Burssuz" },
  { id: 6, fullName: "Elif Arslan", tcNo: "61938472018", age: 27, city: "Ankara - Yenimahalle", postalCode: "06170", grade: 95, scholarshipStatus: "Tam Burslu" },
  { id: 7, fullName: "Emre Çelik", tcNo: "72849102934", age: 28, city: "Ankara - Keçiören", postalCode: "06280", grade: 77, scholarshipStatus: "Kısmi Burslu" },
  { id: 8, fullName: "Selin Yıldız", tcNo: "83920194852", age: 29, city: "Ankara - Etimesgut", postalCode: "06790", grade: 84, scholarshipStatus: "Kısmi Burslu" },
  { id: 9, fullName: "Burak Aydın", tcNo: "91029384756", age: 21, city: "İzmir - Bornova", postalCode: "35040", grade: 63, scholarshipStatus: "Burssuz" },
  { id: 10, fullName: "Merve Koç", tcNo: "10293847560", age: 24, city: "İzmir - Karşıyaka", postalCode: "35540", grade: 90, scholarshipStatus: "Tam Burslu" },
  { id: 11, fullName: "Oğuzhan Kurt", tcNo: "21345678902", age: 26, city: "İzmir - Konak", postalCode: "35220", grade: 72, scholarshipStatus: "Burssuz" },
  { id: 12, fullName: "Deniz Aksoy", tcNo: "32456789014", age: 29, city: "İzmir - Buca", postalCode: "35390", grade: 86, scholarshipStatus: "Kısmi Burslu" },
];

function maskName(name: string): string {
  return name
    .split(" ")
    .map((p) => (p.length <= 1 ? "*" : `${p[0]}${"*".repeat(Math.min(4, p.length - 1))}`))
    .join(" ");
}

function maskTc(tc: string): string {
  return `${tc.slice(0, 2)}*******${tc.slice(-2)}`;
}

export function applyKAnonymity(
  dataset: PrivacyRecord[],
  k: 2 | 3 | 5 | 10,
  maskIdentifiers: boolean
): KAnonymityResult {
  // Generalization hierarchy based on target k:
  // k=2 -> 5-year age buckets, City-level, 3-digit postal prefix
  // k=3 -> 5-year age buckets, Region-level, 2-digit postal prefix
  // k=5 -> 10-year age buckets, Country/Region-level, 1-digit postal prefix
  // k=10 -> All-age range [20-30], Türkiye, *****
  const generalize = (r: PrivacyRecord) => {
    if (k === 2) {
      const ageRange = r.age <= 25 ? "20-25" : "26-30";
      const regionGroup = r.city.split(" - ")[0];
      const postalGroup = `${r.postalCode.slice(0, 2)}***`;
      return { ageRange, regionGroup, postalGroup };
    }
    if (k === 3) {
      const ageRange = r.age <= 25 ? "20-25" : "26-30";
      const regionGroup = r.city.startsWith("İstanbul")
        ? "Marmara"
        : "İç Anadolu / Ege";
      const postalGroup = `${r.postalCode.slice(0, 1)}****`;
      return { ageRange, regionGroup, postalGroup };
    }
    if (k === 5) {
      const ageRange = "20-30";
      const regionGroup = r.city.startsWith("İstanbul")
        ? "Marmara"
        : "İç Anadolu / Ege";
      const postalGroup = "*****";
      return { ageRange, regionGroup, postalGroup };
    }
    return {
      ageRange: "20-30",
      regionGroup: "Türkiye",
      postalGroup: "*****",
    };
  };

  const groups = new Map<string, PrivacyRecord[]>();
  const generalizedMap = new Map<
    number,
    { ageRange: string; regionGroup: string; postalGroup: string; key: string }
  >();

  for (const r of dataset) {
    const g = generalize(r);
    const key = `${g.ageRange}|${g.regionGroup}|${g.postalGroup}`;
    generalizedMap.set(r.id, { ...g, key });
    const list = groups.get(key) || [];
    list.push(r);
    groups.set(key, list);
  }

  const classIdMap = new Map<string, string>();
  let cIdx = 1;
  for (const key of groups.keys()) {
    classIdMap.set(key, `EC-${cIdx++}`);
  }

  const records: AnonymizedRecord[] = dataset.map((r) => {
    const g = generalizedMap.get(r.id)!;
    const eqClass = groups.get(g.key) || [];
    return {
      id: r.id,
      maskedName: maskIdentifiers ? maskName(r.fullName) : r.fullName,
      maskedTc: maskIdentifiers ? maskTc(r.tcNo) : r.tcNo,
      ageRange: g.ageRange,
      regionGroup: g.regionGroup,
      postalGroup: g.postalGroup,
      grade: r.grade,
      scholarshipStatus: r.scholarshipStatus,
      equivalenceClassId: classIdMap.get(g.key) || "EC-1",
      classSize: eqClass.length,
    };
  });

  const sizes = Array.from(groups.values()).map((g) => g.length);
  const minClassSize = sizes.length > 0 ? Math.min(...sizes) : 0;

  // Information loss metric based on quasi-identifier generalization depth (0..100%)
  const lossByK: Record<number, number> = {
    2: 38.5,
    3: 54.2,
    5: 76.8,
    10: 94.5,
  };
  const infoLoss = lossByK[k] ?? 50;

  return {
    k,
    records,
    equivalenceClassCount: groups.size,
    minClassSize,
    satisfiedK: minClassSize >= k,
    informationLossPct: infoLoss,
    dataUtilityPct: Math.round((100 - infoLoss) * 10) / 10,
  };
}

