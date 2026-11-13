import { Router } from "express";
import { ActivityAnalyzeBody } from "@workspace/api-zod";
import { analyzeActivity, ActivityInputError } from "@workspace/activity-core";

export function createActivityRouter() {
  const router = Router();
  const requests = new Map<string, { count: number; reset: number }>();
  router.post("/analyze", (req, res) => {
    const parsed = ActivityAnalyzeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid activity track." });
      return;
    }
    const now = Date.now();
    for (const [ip, bucket] of requests)
      if (bucket.reset <= now) requests.delete(ip);
    const ip = req.ip ?? "unknown";
    const bucket = requests.get(ip) ?? { count: 0, reset: now + 60000 };
    if (bucket.count >= 60) {
      res
        .status(429)
        .json({ error: "Please wait before analyzing another activity." });
      return;
    }
    bucket.count++;
    requests.set(ip, bucket);
    try {
      // Coordinates are processed in memory only, never logged or sent to an LLM.
      res.setHeader("Cache-Control", "no-store");
      res.json(analyzeActivity(parsed.data));
    } catch (error) {
      if (!(error instanceof ActivityInputError)) throw error;
      res.status(400).json({ error: error.message });
    }
  });
  return router;
}
