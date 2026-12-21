// The support answers database (table kb_answers, kept by Ichha and Ether through the Ops dashboard), read with a read-only login (KB_DATABASE_URL).
// Rows come back with the same keys the sheet used ("Public answer", "Status"...), so the rest of Ether doesn't change.
import { neon } from "@neondatabase/serverless";

export const kbDbConfigured = () => !!process.env.KB_DATABASE_URL;

const STATUS = { draft: "Draft", proposed: "Proposed", live: "Live", retired: "Retired" };
let sql = null;

// statuses: lowercase names, e.g. ["live"]. → rows, or throws if the database can't be read
export async function dbEntries(statuses = ["live"]) {
  sql ||= neon(process.env.KB_DATABASE_URL);
  const rows = await sql.query(
    `SELECT code, topic, programs, platform, question, phrasings, answer, notes, handoff, status FROM kb_answers WHERE status = ANY($1) ORDER BY id`,
    [statuses]
  );
  return rows.map((r) => ({
    ID: r.code, Topic: r.topic, Programs: r.programs, Platform: r.platform, Question: r.question, "Other phrasings": r.phrasings,
    "Public answer": r.answer, "Ether notes": r.notes, "Hand to Ichha when": r.handoff, Status: STATUS[r.status] || r.status,
  }));
}
