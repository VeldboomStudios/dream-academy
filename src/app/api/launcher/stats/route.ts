import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Launcher usage totals for the Studio Hub's visitors page: the same numbers as /launcher-stats, as JSON.
// Only counts leave the server, never install IDs or feedback.

export const dynamic = "force-dynamic";

// SHA-256 of the hub's read key; the key itself only exists on the hub PC.
const READ_KEY_SHA256 = "5afc8308e3b73b6c04e5d1cab5810a0e095d386739540862ea709e2fb720288e";

export async function GET(req: Request) {
  const key = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const given = createHash("sha256").update(key).digest("hex");
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(READ_KEY_SHA256))) {
    return NextResponse.json({ error: "not allowed" }, { status: 401 });
  }

  const asked = Number(new URL(req.url).searchParams.get("days"));
  const days = [1, 7, 30, 90, 365].includes(asked) ? asked : 30;
  const where = { createdAt: { gte: new Date(Date.now() - days * 24 * 3600 * 1000) } };
  const [installs, events, apps, versions, playtime] = await Promise.all([
    db.launcherEvent.findMany({ where, distinct: ["installId"], select: { installId: true } }),
    db.launcherEvent.groupBy({ by: ["event"], where, _count: true }),
    db.launcherEvent.groupBy({ by: ["gameId", "event"], where: { ...where, gameId: { not: null } }, _count: true }),
    db.launcherEvent.groupBy({ by: ["version"], where: { ...where, event: "launcher_started" }, _count: true }),
    db.launcherEvent.groupBy({ by: ["gameId"], where: { ...where, event: "game_closed" }, _sum: { sessionMs: true } }),
  ]);

  return NextResponse.json({
    days,
    installs: installs.length,
    events: Object.fromEntries(events.map((e) => [e.event, e._count])),
    apps: apps.map((a) => ({ app: a.gameId, event: a.event, count: a._count })),
    versions: versions.map((v) => ({ version: v.version, starts: v._count })),
    playtime: playtime.map((p) => ({ app: p.gameId, ms: p._sum.sessionMs ?? 0 })),
  });
}
