/**
 * Ether bridge for the "EP Support KB" Google Sheet.
 *
 * What it does for Ether (the website support agent):
 *   - Serves the Entries tab, so Ether always answers from the live sheet.
 *   - Writes Zendesk tickets into the Zendesk Log tab and suggested answers
 *     into Entries (Status = "Proposed"), from the daily learning job.
 *   - Logs every handoff to Ichha in the Handoffs tab.
 *   - Emails visitors a 6-digit code so Ether can confirm who they are
 *     before it looks at their account.
 *
 * SETUP (once):
 *   1. Open the EP Support KB sheet > Extensions > Apps Script.
 *   2. Add a file called EtherBridge, paste this in, save.
 *   3. Project Settings (gear) > Script properties > add:
 *        TOKEN     = the same value as KB_TOKEN in Vercel
 *        FROM      = hello@embodiedphilosophy.com  (optional: a Gmail "send as" alias)
 *   4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *      Copy the Web app URL into KB_URL in Vercel.
 */

var STATUS_DEFAULT = "Approved,Live";

function doGet(e) { return handle_(e, null); }
function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || "{}"); } catch (err) {}
  return handle_(e, body);
}

function handle_(e, body) {
  var p = e.parameter || {};
  var props = PropertiesService.getScriptProperties();
  var token = (body && body.token) || p.token;
  if (!token || token !== props.getProperty("TOKEN")) return out_({ error: "unauthorized" });
  var action = (body && body.action) || p.action || "entries";
  try {
    switch (action) {
      case "entries": return out_({ entries: entries_((p.statuses || (body && body.statuses) || STATUS_DEFAULT)) });
      case "all_entries": return out_({ entries: entries_("*") });
      case "get_cursor": return out_({ cursor: props.getProperty("ZENDESK_CURSOR") || "" });
      case "set_cursor": props.setProperty("ZENDESK_CURSOR", String(body.cursor || "")); return out_({ ok: true });
      case "log_tickets": return out_({ added: logTickets_(body.rows || []) });
      case "propose": return out_({ added: propose_(body.proposals || []) });
      case "log_handoff": appendRow_("Handoffs", body.row || []); return out_({ ok: true });
      case "send_code": return out_(sendCode_(body.email, body.code));
      default: return out_({ error: "unknown_action" });
    }
  } catch (err) {
    return out_({ error: String(err) });
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error("Missing tab: " + name);
  return sh;
}

function entries_(statuses) {
  var values = sheet_("Entries").getDataRange().getValues();
  var head = values.shift();
  var want = statuses === "*" ? null : String(statuses).split(",").map(function (s) { return s.trim().toLowerCase(); });
  return values
    .filter(function (r) { return r[0]; })
    .map(function (r) {
      var o = {};
      head.forEach(function (h, i) { o[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], "UTC", "yyyy-MM-dd") : r[i]; });
      return o;
    })
    .filter(function (o) { return !want || want.indexOf(String(o.Status || "").trim().toLowerCase()) !== -1; });
}

function appendRow_(tab, row) {
  sheet_(tab).appendRow(row);
}

// Zendesk Log: Ticket | Created (UTC) | Channel | Subject | Status | Tags | Entry (from chat) | From Ether | Replies
function logTickets_(rows) {
  var sh = sheet_("Zendesk Log");
  var seen = {};
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { seen[String(r[0])] = true; });
  var fresh = rows.filter(function (r) { return !seen[String(r[0])]; });
  if (fresh.length) sh.getRange(sh.getLastRow() + 1, 1, fresh.length, fresh[0].length).setValues(fresh);
  return fresh.length;
}

// Suggested answers go into Entries with Status "Proposed" and Public "No".
// Ichha approves by changing Status to Approved (and Jake sets Public = Yes for the Help Centre).
function propose_(proposals) {
  var sh = sheet_("Entries");
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var ids = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues().map(function (r) { return String(r[0]); });
  var n = 0;
  var today = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd");
  proposals.forEach(function (pr) {
    var k = 1, id;
    do { id = "z" + ("0" + k).slice(-2); k++; } while (ids.indexOf(id) !== -1);
    ids.push(id);
    var o = {
      "ID": id, "Replaces": pr.replaces || "", "Topic": pr.topic || "", "Programs": pr.programs || "All",
      "Platform": pr.platform || "", "Question": pr.question || "", "Other phrasings": pr.phrasings || "",
      "Public answer": pr.answer || "", "Ether notes": pr.notes || "", "Hand to Ichha when": pr.handoff || "",
      "Public": "No", "Status": "Proposed", "Owner": "Ichha", "Last reviewed": today,
      "Open question": pr.evidence ? "From Zendesk tickets " + pr.evidence : "",
    };
    sh.appendRow(head.map(function (h) { return o[h] !== undefined ? o[h] : ""; }));
    n++;
  });
  return n;
}

function sendCode_(email, code) {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(String(code))) return { error: "bad_request" };
  var cache = CacheService.getScriptCache();
  var key = "codes:" + email.toLowerCase();
  var count = Number(cache.get(key) || 0);
  if (count >= 4) return { error: "too_many" };
  cache.put(key, String(count + 1), 3600);
  var from = PropertiesService.getScriptProperties().getProperty("FROM");
  var subject = "Your Embodied Philosophy verification code: " + code;
  var text = "Hi,\n\nYour code for the chat on embodiedphilosophy.com is " + code + ".\n\n" +
    "It works for 15 minutes. If you didn't ask for it, you can ignore this email.\n\nEmbodied Philosophy";
  var opts = { name: "Embodied Philosophy" };
  if (from) { opts.from = from; GmailApp.sendEmail(email, subject, text, opts); }
  else MailApp.sendEmail(email, subject, text, opts);
  return { ok: true };
}
