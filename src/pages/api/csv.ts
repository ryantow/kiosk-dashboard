import type { NextApiRequest, NextApiResponse } from "next";
import { getPool } from "../../lib/db/client";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).end();

  try {
    const pool = getPool();
    const kiosk_id = typeof req.query.kiosk_id === "string" ? req.query.kiosk_id : undefined;

    const params: unknown[] = [];
    let where = "";
    if (kiosk_id && kiosk_id !== "all") {
      params.push(kiosk_id);
      where = "WHERE kiosk_id = $1";
    }

    const { rows } = await pool.query(
      `SELECT id, session_id, kiosk_id, event_type, timestamp_utc, duration_ms, metadata, created_at
       FROM session_events
       ${where}
       ORDER BY created_at DESC`,
      params
    );

    const headers = [
      "event_id",
      "session_id",
      "kiosk_id",
      "event_type",
      "timestamp_utc",
      "duration_seconds",
      "step",
      "category",
      "source",
    ];

    const escapeCsv = (val: unknown) => {
      if (val === null || val === undefined) return "";
      const str = String(val);
      return str.includes(",") || str.includes('"') || str.includes("\n")
        ? `"${str.replace(/"/g, '""')}"`
        : str;
    };

    const lines = [headers.join(",")];
    for (const r of rows) {
      const meta = r.metadata || {};
      const durationSec = r.duration_ms ? Math.round((Number(r.duration_ms) / 1000) * 10) / 10 : "";
      lines.push(
        [
          r.id,
          r.session_id,
          r.kiosk_id,
          r.event_type,
          r.timestamp_utc ? new Date(r.timestamp_utc).toISOString() : "",
          durationSec,
          meta.step || "",
          meta.category || "",
          meta.source || "",
        ]
          .map(escapeCsv)
          .join(",")
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="kiosk-analytics-${Date.now()}.csv"`);
    return res.status(200).send(lines.join("\n"));
  } catch (err) {
    console.error("csv export error:", err);
    return res.status(500).json({ error: "failed_to_export_csv" });
  }
}
