import type { NextApiRequest, NextApiResponse } from "next";
import { getDashboardMetrics } from "../../lib/db/analytics";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).end();

  try {
    const experience = typeof req.query.experience === "string" ? req.query.experience : "kiosk";
    const start_date = typeof req.query.start_date === "string" ? req.query.start_date : undefined;
    const end_date = typeof req.query.end_date === "string" ? req.query.end_date : undefined;

    const data = await getDashboardMetrics({ experience, start_date, end_date });
    return res.status(200).json(data);
  } catch (err) {
    console.error("metrics error:", err);
    return res.status(500).json({
      error: "failed_to_compute_metrics",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
