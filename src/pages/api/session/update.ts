import type { NextApiRequest, NextApiResponse } from "next";
import { insertSessionEvent } from "../../../lib/db/analytics";
import type { EventType } from "../../../lib/db/analytics";

const allowed: EventType[] = [
  "session_start",
  "step_reached",
  "session_completed",
  "session_timeout",
  "restart_click",
  "fulfillment_view",
  "wallpaper_download",
  "learn_more_click",
];

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();

  try {
    const { session_id, kiosk_id, timestamp, duration_ms, event_type, metadata } = req.body || {};

    if (!session_id || !event_type) {
      return res.status(400).json({ error: "missing fields: session_id, event_type" });
    }
    if (!allowed.includes(event_type as EventType)) {
      return res.status(400).json({ error: `invalid event_type: ${event_type}` });
    }

    await insertSessionEvent({
      session_id,
      kiosk_id: kiosk_id || "unknown",
      timestamp: timestamp || null,
      duration_ms: duration_ms !== undefined ? Number(duration_ms) : null,
      event_type: event_type as EventType,
      metadata: metadata || {},
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("session update error:", err);
    return res.status(500).json({ error: "internal_error" });
  }
}
