import { getPool } from "./client";

export type EventType =
  | "session_start"
  | "step_reached"        // e.g., prompt_1, prompt_2, prompt_3, campaign, selection
  | "session_completed"   // triggered on hitting selection screen
  | "session_timeout"     // idle modal expired
  | "restart_click"       // manual restart tapped
  | "fulfillment_view"    // mobile page opened (?src=kiosk or ?src=byod)
  | "wallpaper_download"  // user saved wallpaper
  | "learn_more_click";   // outbound Capital One CTA clicked

export type InsertArgs = {
  session_id: string;
  kiosk_id: string;
  timestamp?: string | null;
  duration_ms?: number | null;
  event_type: EventType;
  metadata?: {
    step?: string;
    category?: string;
    source?: string;
    [key: string]: unknown;
  };
};

export type KioskMetricsRow = {
  kiosk_id: string;
  engagementStart: number;
  productImpression: number;
  coreActivityCompletion: number;
  userFulfillment: number;
  totalRestarts: number;
  totalSessionVolume: number;
  replayIntensity: number;
  medianSessionDwellTimeSec: number;
  wallpaperDownloads: number;
  learnMoreClicks: number;
  funnel: {
    prompt_1: number;
    prompt_2: number;
    prompt_3: number;
    campaign: number;
    selection: number;
    fulfillment: number;
  };
  categoryCounts: Record<string, number>;
};

async function ensureSchema() {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS session_events (
      id             bigserial PRIMARY KEY,
      session_id     text NOT NULL,
      kiosk_id       text NOT NULL,
      event_type     text NOT NULL,
      timestamp_utc  timestamptz NULL,
      duration_ms    integer NULL,
      metadata       jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at     timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE session_events ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
    CREATE INDEX IF NOT EXISTS session_events_session_id_idx ON session_events (session_id);
    CREATE INDEX IF NOT EXISTS session_events_event_type_idx ON session_events (event_type);
    CREATE INDEX IF NOT EXISTS session_events_kiosk_id_idx ON session_events (kiosk_id);
  `);
}

export async function insertSessionEvent(args: InsertArgs) {
  await ensureSchema();
  const pool = getPool();

  const {
    session_id,
    kiosk_id,
    timestamp = null,
    duration_ms = null,
    event_type,
    metadata = {},
  } = args;

  await pool.query(
    `INSERT INTO session_events
       (session_id, kiosk_id, event_type, timestamp_utc, duration_ms, metadata)
     VALUES ($1, $2, $3, COALESCE(CAST($4 AS timestamptz), now()), $5, $6::jsonb)`,
    [session_id, kiosk_id, event_type, timestamp, duration_ms, JSON.stringify(metadata)]
  );
}

function getMedian(numbers: number[]): number {
  if (numbers.length === 0) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(median * 10) / 10;
}

export async function getDashboardMetrics(filters?: {
  experience?: string; // 'kiosk' | 'byod'
  start_date?: string;
  end_date?: string;
}) {
  await ensureSchema();
  const pool = getPool();

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters?.start_date) {
    params.push(filters.start_date);
    conditions.push(`created_at >= CAST($${params.length} AS timestamptz)`);
  }
  if (filters?.end_date) {
    params.push(filters.end_date);
    conditions.push(`created_at <= CAST($${params.length} AS timestamptz)`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const { rows } = await pool.query(
    `SELECT session_id, kiosk_id, event_type, duration_ms, metadata, created_at
     FROM session_events
     ${whereClause}
     ORDER BY created_at ASC`,
    params
  );

  // 1. Group events by session_id
  const sessions = new Map<
    string,
    {
      kiosk_id: string;
      experience: "kiosk" | "byod";
      started: boolean;
      steps: Set<string>;
      restarts: number;
      endDurationSec: number | null;
      category: string | null;
      fulfilled: boolean;
      downloaded: boolean;
      learnedMore: boolean;
    }
  >();

  for (const row of rows) {
    let meta: Record<string, unknown> = {};
    if (row.metadata && typeof row.metadata === "object") {
      meta = row.metadata;
    } else if (typeof row.metadata === "string") {
      try {
        meta = JSON.parse(row.metadata);
      } catch {
        meta = {};
      }
    }

    const rawKioskId = String(row.kiosk_id || "unknown");
    const isByod =
      rawKioskId.toLowerCase().startsWith("byod") ||
      rawKioskId.toLowerCase().startsWith("mobile") ||
      meta.source === "byod";

    if (!sessions.has(row.session_id)) {
      sessions.set(row.session_id, {
        kiosk_id: rawKioskId,
        experience: isByod ? "byod" : "kiosk",
        started: false,
        steps: new Set<string>(),
        restarts: 0,
        endDurationSec: null,
        category: null,
        fulfilled: false,
        downloaded: false,
        learnedMore: false,
      });
    }

    const s = sessions.get(row.session_id)!;
    if (isByod) s.experience = "byod";

    switch (row.event_type) {
      case "session_start":
        s.started = true;
        s.steps.add("prompt_1");
        if (Array.isArray(meta.stepsReached)) {
          for (const st of meta.stepsReached) {
            s.steps.add(String(st));
          }
        }
        break;

      case "step_reached":
        s.started = true;
          if (meta.step) {
          for (const st of meta.stepsReached) {
              const normalizedStep = String(meta.step) === "campaign" ? "loading" : String(st);
              s.steps.add(normalizedStep);
            }
          }
          if (Array.isArray(meta.userChoices)) {
            const catEntry = (
              meta.userChoices as Array<{ stepId?: string; label?: string }>
            ).find((c) => c.stepId === "category");
            if (catEntry?.label) {
              s.category = String(catEntry.label);
            }
          } else if (meta.category) {
            s.category = String(meta.category);
          }
          break;

      case "session_completed":
      case "session_timeout":
        s.started = true;
        if (Array.isArray(meta.stepsReached)) {
          for (const st of meta.stepsReached) {
            s.steps.add(String(st));
          }
        }
        if (Array.isArray(meta.userChoices)) {
          const catEntry = (
            meta.userChoices as Array<{ stepId?: string; label?: string }>
          ).find((c) => c.stepId === "category");
          if (catEntry?.label) {
            s.category = String(catEntry.label);
          }
        }
        if (typeof meta.restartClicks === "number") {
          s.restarts = Math.max(s.restarts, meta.restartClicks);
        }
        if (row.duration_ms && row.duration_ms > 0) {
          s.endDurationSec = Math.round(row.duration_ms / 1000);
        }
        break;

      case "restart_click":
        s.restarts += 1;
        if (row.duration_ms && row.duration_ms > 0) {
          s.endDurationSec = Math.round(row.duration_ms / 1000);
        }
        break;

      case "fulfillment_view":
        s.fulfilled = true;
        s.steps.add("fulfillment");
        break;

      case "wallpaper_download":
        s.downloaded = true;
        break;

      case "learn_more_click":
        s.learnedMore = true;
        break;
    }
  }

  // Filter sessions by active tab ('kiosk' or 'byod')
  const targetExp = filters?.experience === "byod" ? "byod" : "kiosk";
  const filteredSessions = Array.from(sessions.values()).filter(
    (s) => s.experience === targetExp
  );

  // Helper to compute metrics for any subset of sessions
  const aggregate = (subset: typeof filteredSessions, id: string): KioskMetricsRow => {
    const started = subset.filter((s) => s.started);
    const totalStarts = started.length;
    const totalRestarts = subset.reduce((sum, s) => sum + s.restarts, 0);
    const totalSessionVolume = totalStarts + totalRestarts;
    const replayIntensity =
      totalStarts > 0 ? Math.round((totalSessionVolume / totalStarts) * 100) / 100 : 0;

    const durations = started
      .map((s) => s.endDurationSec)
      .filter((d): d is number => d !== null && d > 0);

    const categoryCounts: Record<string, number> = {};
    for (const s of started) {
      if (s.category) {
        categoryCounts[s.category] = (categoryCounts[s.category] || 0) + 1;
      }
    }

    return {
      kiosk_id: id,
      engagementStart: totalStarts,
      productImpression: started.filter((s) => s.steps.has("campaign") || s.steps.has("loading")).length,
      coreActivityCompletion: started.filter((s) => s.steps.has("selection")).length,
      userFulfillment: subset.filter((s) => s.fulfilled).length,
      totalRestarts,
      totalSessionVolume,
      replayIntensity,
      medianSessionDwellTimeSec: getMedian(durations),
      wallpaperDownloads: subset.filter((s) => s.downloaded).length,
      learnMoreClicks: subset.filter((s) => s.learnedMore).length,
      funnel: {
        prompt_1: started.filter((s) => s.steps.has("prompt_1")).length,
        prompt_2: started.filter((s) => s.steps.has("prompt_2")).length,
        prompt_3: started.filter((s) => s.steps.has("prompt_3")).length,
        campaign: started.filter((s) => s.steps.has("campaign") || s.steps.has("loading")).length,
        selection: started.filter((s) => s.steps.has("selection")).length,
        fulfillment: subset.filter((s) => s.fulfilled).length,
      },
      categoryCounts,
    };
  };

  // 2. Group filtered sessions by kiosk_id for the per-location table
  const byKiosk = new Map<string, typeof filteredSessions>();
  for (const s of filteredSessions) {
    if (!byKiosk.has(s.kiosk_id)) byKiosk.set(s.kiosk_id, []);
    byKiosk.get(s.kiosk_id)!.push(s);
  }

  const kioskRows: KioskMetricsRow[] = Array.from(byKiosk.entries()).map(([id, list]) =>
    aggregate(list, id)
  );

  // 3. Overall totals for the top cards + combined funnel & category breakdown
  const totals = aggregate(filteredSessions, "all");

  return {
    totals,
    rows: kioskRows,
  };
}
