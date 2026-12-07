/**
 * Demo data for local demo mode.
 * Usage: pnpm seed:demo   (runs only when LOCAL_DEMO=true in .env)
 *
 * It empties every table and fills them with fictional demo data,
 * so use it only on a local demo database.
 */
import "dotenv/config";
import mysql from "mysql2/promise";

if (process.env.LOCAL_DEMO !== "true") {
  console.error("LOCAL_DEMO=true 인 로컬 데모 DB에서만 실행할 수 있습니다.");
  process.exit(1);
}

const conn = await mysql.createConnection(process.env.DATABASE_URL);
const q = (sql, params = []) => conn.execute(sql, params);

const year = new Date().getFullYear();
const d = (m, day) => `${year}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

console.log("데모 데이터를 넣는 중...");

await q("SET FOREIGN_KEY_CHECKS = 0");
for (const t of ["notifications", "leave_adjustments", "leave_requests", "leave_balances", "employees", "teams", "users"]) {
  await q(`DELETE FROM \`${t}\``);
  await q(`ALTER TABLE \`${t}\` AUTO_INCREMENT = 1`);
}
await q("SET FOREIGN_KEY_CHECKS = 1");

// ── users ──────────────────────────────────────────
const people = [
  // openId, name, role, dept, position, entryDate, empNo
  ["demo-admin", "김하늘", "admin", "인사팀", "인사 담당자", "2019-03-04", "D-001"],
  ["demo-dev-lead", "이도윤", "user", "개발팀", "팀장", "2018-07-02", "D-002"],
  ["demo-dev-1", "박서준", "user", "개발팀", "선임 개발자", "2021-04-12", "D-003"],
  ["demo-dev-2", "최유나", "user", "개발팀", "주니어 개발자", "2024-09-02", "D-004"],
  ["demo-design-lead", "오세린", "user", "디자인팀", "팀장", "2020-01-06", "D-005"],
  ["demo-design-1", "한지민", "user", "디자인팀", "UI 디자이너", "2022-11-14", "D-006"],
];
const id = {};
for (const [openId, name, role] of people) {
  const [r] = await q(
    "INSERT INTO users (openId, name, email, loginMethod, role) VALUES (?, ?, ?, 'demo', ?)",
    [openId, name, `${openId}@demo.local`, role]
  );
  id[openId] = r.insertId;
}

// ── teams ──────────────────────────────────────────
const [dev] = await q("INSERT INTO teams (name, description, approverId) VALUES ('개발팀', '서비스 개발', ?)", [id["demo-dev-lead"]]);
const [design] = await q("INSERT INTO teams (name, description, approverId) VALUES ('디자인팀', 'UI·브랜드 디자인', ?)", [id["demo-design-lead"]]);
const teamOf = { 개발팀: dev.insertId, 디자인팀: design.insertId };

// ── employees ──────────────────────────────────────
for (const [openId, , , dept, pos, entry, empNo] of people) {
  await q(
    "INSERT INTO employees (userId, employeeNumber, department, position, entryDate, teamId, status) VALUES (?, ?, ?, ?, ?, ?, 'active')",
    [id[openId], empNo, dept, pos, entry, teamOf[dept] ?? null]
  );
}

// ── leave requests ─────────────────────────────────
// [openId, type, start, end, days, reason, status, teamStatus, rejectionReason]
const reqs = [
  ["demo-dev-1", "annual", d(3, 18), d(3, 20), 3, "가족 여행", "approved", "approved", null],
  ["demo-dev-1", "half_pm", d(6, 5), d(6, 5), 0.5, "병원 진료", "approved", "approved", null],
  ["demo-dev-2", "annual", d(8, 11), d(8, 12), 2, "여름 휴가", "approved", "approved", null],
  ["demo-design-1", "sick", d(4, 2), d(4, 2), 1, "감기", "approved", "approved", null],
  ["demo-dev-lead", "annual", d(10, 6), d(10, 8), 3, "추석 연휴 연결", "approved", "approved", null],
  ["demo-design-1", "annual", d(12, 15), d(12, 16), 2, "개인 사유", "rejected", "approved", "연말 출시 일정과 겹쳐 다음 주로 조정 부탁드립니다."],
  // 관리자 승인 대기 (팀장 승인 완료)
  ["demo-dev-1", "annual", d(12, 22), d(12, 24), 3, "연말 휴가", "pending", "approved", null],
  // 팀장 승인 대기
  ["demo-dev-2", "half_am", d(12, 18), d(12, 18), 0.5, "은행 업무", "pending", "pending", null],
  ["demo-design-1", "special", d(12, 29), d(12, 29), 1, "가족 행사", "pending", "pending", null],
];
const reqIds = [];
for (const [openId, type, s, e, days, reason, status, teamStatus, rej] of reqs) {
  const uid = id[openId];
  const leaderId = openId.startsWith("demo-dev") ? id["demo-dev-lead"] : id["demo-design-lead"];
  const [r] = await q(
    `INSERT INTO leave_requests
      (userId, leaveType, startDate, endDate, totalDays, reason, status, teamApprovalStatus, teamApproverId, teamApprovedAt, approverId, rejectionReason, approvedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uid, type, s, e, days, reason, status, teamStatus,
      teamStatus === "approved" ? leaderId : null,
      teamStatus === "approved" ? new Date() : null,
      status === "pending" ? null : id["demo-admin"],
      rej,
      status === "approved" ? new Date() : null,
    ]
  );
  reqIds.push(r.insertId);
}

// ── leave balances ─────────────────────────────────
const granted = { "demo-admin": 18, "demo-dev-lead": 19, "demo-dev-1": 16, "demo-dev-2": 11, "demo-design-lead": 17, "demo-design-1": 15 };
for (const [openId] of people) {
  const used = reqs
    .filter(r => r[0] === openId && r[6] === "approved" && ["annual", "half_am", "half_pm"].includes(r[1]))
    .reduce((a, r) => a + r[4], 0);
  const total = granted[openId];
  await q(
    "INSERT INTO leave_balances (userId, fiscalYear, totalGranted, used, remaining) VALUES (?, ?, ?, ?, ?)",
    [id[openId], year, total, used, total - used]
  );
}

// ── leave adjustment (history example) ─────────────
await q(
  "INSERT INTO leave_adjustments (userId, fiscalYear, adjustmentDays, reason, adjustedBy) VALUES (?, ?, 1, '프로젝트 마감 주말 근무 보상', ?)",
  [id["demo-dev-1"], year, id["demo-admin"]]
);
await q("UPDATE leave_balances SET totalGranted = totalGranted + 1, remaining = remaining + 1 WHERE userId = ? AND fiscalYear = ?", [id["demo-dev-1"], year]);

// ── notifications ──────────────────────────────────
const notes = [
  [id["demo-dev-lead"], "team_leave_request", "팀 연차 승인 요청", "최유나님이 오전 반차를 신청했습니다.", reqIds[7], false],
  [id["demo-design-lead"], "team_leave_request", "팀 연차 승인 요청", "한지민님이 특별휴가를 신청했습니다.", reqIds[8], false],
  [id["demo-admin"], "leave_request_submitted", "새 연차 신청", "박서준님의 연말 휴가가 팀장 승인을 거쳐 도착했습니다.", reqIds[6], false],
  [id["demo-dev-1"], "team_leave_approved", "팀장 승인 완료", "연말 휴가가 팀장 승인을 받았습니다. 관리자 승인을 기다리는 중입니다.", reqIds[6], false],
  [id["demo-dev-1"], "leave_approved", "연차 승인", "3월 가족 여행 연차가 최종 승인되었습니다.", reqIds[0], true],
  [id["demo-design-1"], "leave_rejected", "연차 반려", "12월 연차가 반려되었습니다. 사유를 확인해 주세요.", reqIds[5], false],
];
for (const [uid, type, title, message, rel, read] of notes) {
  await q(
    "INSERT INTO notifications (userId, type, title, message, relatedId, isRead) VALUES (?, ?, ?, ?, ?, ?)",
    [uid, type, title, message, rel, read]
  );
}

await conn.end();
console.log("완료! pnpm dev:local 로 서버를 켜고 http://localhost:3000 에 접속하세요.");
