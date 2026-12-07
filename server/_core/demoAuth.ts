/**
 * Local demo login.
 *
 * Manus OAuth is not available outside the Manus platform, so when
 * LOCAL_DEMO=true this file adds a small login page that signs you in
 * as one of the seeded demo accounts (see scripts/seed-demo.mjs).
 * Nothing here is registered unless LOCAL_DEMO=true.
 */
import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import type { Express, Request, Response } from "express";
import { eq, like } from "drizzle-orm";
import { employees, teams, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { getSessionCookieOptions } from "./cookies";
import { sdk } from "./sdk";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function registerDemoAuthRoutes(app: Express) {
  if (process.env.LOCAL_DEMO !== "true") return;

  console.log("[Demo] LOCAL_DEMO=true → demo login enabled at /api/demo");

  app.get("/api/demo", async (_req: Request, res: Response) => {
    const db = await getDb();
    if (!db) {
      res.status(500).send("DATABASE_URL is not set. Check your .env file.");
      return;
    }

    const rows = await db
      .select({
        openId: users.openId,
        name: users.name,
        role: users.role,
        department: employees.department,
        position: employees.position,
        teamName: teams.name,
        leaderOf: teams.approverId,
        userId: users.id,
      })
      .from(users)
      .leftJoin(employees, eq(employees.userId, users.id))
      .leftJoin(teams, eq(teams.approverId, users.id))
      .where(like(users.openId, "demo-%"));

    const label = (r: (typeof rows)[number]) =>
      r.role === "admin" ? "관리자" : r.leaderOf ? "팀장" : "팀원";

    const items = rows.length
      ? rows
          .map(
            r => `
        <a class="item" href="/api/demo/login?openId=${encodeURIComponent(r.openId)}">
          <span class="badge ${label(r) === "관리자" ? "admin" : label(r) === "팀장" ? "lead" : ""}">${label(r)}</span>
          <strong>${esc(r.name)}</strong>
          <span class="meta">${esc(r.department)} · ${esc(r.position)}</span>
        </a>`
          )
          .join("")
      : `<p class="empty">데모 계정이 없습니다. <code>pnpm seed:demo</code>를 먼저 실행하세요.</p>`;

    res.type("html").send(`<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>데모 로그인 · 연차 관리 시스템</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body{font-family:Pretendard,"Malgun Gothic",system-ui,sans-serif;background:#f4f5f7;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
  .card{background:#fff;border-radius:20px;padding:32px;width:380px;box-shadow:0 8px 30px rgba(0,0,0,.06)}
  h1{font-size:20px;margin:0 0 4px} p.sub{color:#6b7280;font-size:13px;margin:0 0 20px}
  .item{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid #e5e7eb;border-radius:12px;margin-bottom:8px;text-decoration:none;color:#111}
  .item:hover{border-color:#111}
  .meta{color:#6b7280;font-size:12px;margin-left:auto}
  .badge{font-size:11px;padding:2px 8px;border-radius:99px;background:#eef2ff;color:#4338ca}
  .badge.admin{background:#111;color:#fff} .badge.lead{background:#fef3c7;color:#92400e}
  .empty{color:#b91c1c;font-size:13px}
</style></head><body><div class="card">
<h1>연차 관리 시스템</h1>
<p class="sub">로컬 데모 모드 · 둘러볼 계정을 고르세요</p>
${items}
</div></body></html>`);
  });

  app.get("/api/demo/login", async (req: Request, res: Response) => {
    const openId = typeof req.query.openId === "string" ? req.query.openId : "";
    if (!openId.startsWith("demo-")) {
      res.status(400).send("demo account only");
      return;
    }
    const db = await getDb();
    const found = db
      ? await db.select().from(users).where(eq(users.openId, openId)).limit(1)
      : [];
    const user = found[0];
    if (!user) {
      res.status(404).send("demo account not found. Run pnpm seed:demo first.");
      return;
    }

    const token = await sdk.createSessionToken(user.openId, {
      name: user.name || "demo",
      expiresInMs: ONE_YEAR_MS,
    });
    res.cookie(COOKIE_NAME, token, {
      ...getSessionCookieOptions(req),
      maxAge: ONE_YEAR_MS,
    });
    res.redirect(302, "/");
  });
}
