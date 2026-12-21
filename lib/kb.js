// Knowledge base for the EP support agent.
// Ether reads the live "Entries" tab of the "EP Support KB" Google Sheet through the Make bridge
// (see loadKb below). The KB array here is only a fallback, used if the sheet can't be reached:
// it is the older Answers tab (rows A01–A24), copied 2026-10-06.
import { bridgeConfigured, sheetGet, rowsToObjects } from "./bridge";
import { kbDbConfigured, dbEntries } from "./kbdb";

export const KB = [
  { id: "A01", topic: "Access", ask: "Bought a course but never got login details / can't find my course.",
    answer: "Login details were emailed at sign-up with the subject \"IMPORTANT: Your Login Details to Embodied Philosophy\". Returning customers don't get new details: they sign in with their existing account. Sign in at https://school.embodiedphilosophy.com, open My Library and click See All to see everything they own. If they've forgotten their password, they can use the \"Forgot password\" link on the sign-in page.",
    handoff: "No purchase found under their email, or the course is still missing from My Library after signing in." },
  { id: "A02", topic: "Access", ask: "Paid but the course isn't in My Library.",
    answer: "Sometimes a purchase doesn't attach to the account correctly. Ichha can check the order and add it by hand.",
    handoff: "Always: collect the email used at checkout and order number if they have it." },
  { id: "A03", topic: "Access", ask: "Where are the bonus modules?",
    answer: "Bonus modules are added with the course. In My Library, click See All to view everything, including bonuses.",
    handoff: "They still can't see them after signing in." },
  { id: "A04", topic: "Access", ask: "Bought with a different email; move courses to main account.",
    answer: "Ichha can move purchases to the email they use.",
    handoff: "Always: collect both email addresses." },
  { id: "A05", topic: "Access", ask: "Do I keep access forever? Do I need a membership?",
    answer: "Single course purchases include lifetime access. They're a one-time payment, not a subscription, and no membership is needed to keep watching.",
    handoff: "They were charged again after a one-time purchase." },
  { id: "A06", topic: "Recordings", ask: "Will the live session be recorded? I missed it / left early.",
    answer: "Yes. Live sessions are recorded and the replay is added to the course in My Library, with lifetime access. Registered people sign in and open the course to watch it.",
    handoff: "They registered but the replay isn't showing." },
  { id: "A07", topic: "Recordings", ask: "Can I buy the recording of a past event?",
    answer: "Yes. Most live workshops can still be purchased as a recording from the event's enrollment page on enroll.embodiedphilosophy.com.",
    handoff: "They can't find the replay page for that event." },
  { id: "A08", topic: "Events", ask: "What time is the session in my time zone? Where's the Zoom link?",
    answer: "All event times are listed in Eastern Time (ET). Local time can be checked at https://www.timeanddate.com/worldclock/converter.html. The Zoom link is in the registration email and on the course page.",
    handoff: "They can't find the link and the session is starting soon." },
  { id: "A09", topic: "Refunds", ask: "I'd like a refund.",
    answer: "Individual courses and certificate programs can be refunded within 30 days of purchase. Memberships (monthly or annual, Wisdom School, Sādhana School, Meditation Pass) are NOT refundable, including the first charge after a free trial; members can cancel anytime before their next charge. You never issue refunds yourself.",
    handoff: "A course or certificate program bought within 30 days, or the situation seems unusual (technical problem, hardship, a mistake on our side)." },
  { id: "A10", topic: "Refunds", ask: "Charged twice / charged after I cancelled.",
    answer: "Apologise; Ichha will check the charges and refund anything duplicated.",
    handoff: "Always: collect the email used and the date/amount of the charge." },
  { id: "A11", topic: "Cancellations", ask: "Please cancel my subscription.",
    answer: "Members can cancel anytime and won't be charged again. Memberships aren't refunded, so cancelling before the next charge date avoids another payment. Ichha cancels and confirms. Only if they describe financial hardship, mention that Ichha can pause the membership for a few months instead.",
    handoff: "Always: collect email and which membership." },
  { id: "A12", topic: "Discounts", ask: "Do you offer scholarships or discounts? I can't afford it.",
    answer: "Only when the visitor asks for a discount: offer code 26Scholar25 (25% off at checkout) for general requests, alumni and replays. If they mention financial hardship or living in a lower-income country, offer 26Scholar50 (50% off) instead. Codes apply at checkout for courses and workshops.",
    handoff: "They ask for more than 50% off, a free place, or a discount on a membership renewal." },
  { id: "A13", topic: "Certificates", ask: "Will I get a certificate? CE hours?",
    answer: "Certificates are issued for certificate programs only. Regular courses and workshops don't include a certificate, but on completion EP can send an email confirming completion. Most courses count toward Yoga Alliance non-contact continuing education hours.",
    handoff: "They need their certificate, or want CE hours confirmed for a specific course." },
  { id: "A14", topic: "Materials", ask: "Where are the slides, readings or recommended texts?",
    answer: "Course materials such as slides and study guides are on the course page in My Library. Recommended texts are listed in the course's welcome email.",
    handoff: "The materials are missing from the course." },
  { id: "A15", topic: "Materials", ask: "Can I download the videos?",
    answer: "To protect teachers' work, videos can't be downloaded, but they can be streamed anytime with lifetime access.",
    handoff: "" },
  { id: "A16", topic: "Memberships", ask: "What's included in Wisdom School? How much?",
    answer: "Wisdom School includes the year's live programming (weekly Meditation Mondays, monthly lectures, quarterly workshops) and this year's recordings for $297/year. Wisdom School Plus adds the archive of every learning pathway EP has developed, plus certificate programs and Yoga Alliance CE certificates, for $497/year. Both have monthly options. Neither has a free trial: the only free trial at EP is the 7-day trial on the Meditation Pass monthly plan. Enroll: https://enroll.embodiedphilosophy.com/wisdom-school",
    handoff: "Pricing exceptions or renewal discounts." },
  { id: "A16b", topic: "Memberships", ask: "When is Meditation Mondays? What is the Meditation Pass?",
    answer: "Meditation Mondays is a live guided meditation every Monday at 12pm ET (New York time) on Zoom, led by Wisdom School faculty, and every session is recorded. It's included in Wisdom School and Wisdom School Plus, or on its own with the Meditation Pass: $9.99/month (with a 7-day free trial) or $99/year (no free trial; about two months free compared with monthly). A single session can also be bought as a $14.99 drop-in. The Zoom link is in the registration email and on the course page.",
    handoff: "They registered but didn't get the Zoom link, or can't access a replay." },
  { id: "A17", topic: "Memberships", ask: "Tell me about Sādhana School.",
    answer: "Sādhana School 2026–27 is a year of study in Pratyabhijñā philosophy and rasa theory. Orientation is October 18 and classes begin October 21; every session is recorded. $1,797 for the year or $497 per semester. Members get Sādhana School workshops included. Enroll: https://enroll.embodiedphilosophy.com/sadhana-school",
    handoff: "They paid separately for a workshop that's included for members (refund)." },
  { id: "A18", topic: "Email", ask: "Too many emails / how do I unsubscribe?",
    answer: "Use the unsubscribe link at the bottom of any email. Right now that unsubscribes them from all marketing emails.",
    handoff: "They want their data deleted entirely." },
  { id: "A19", topic: "Privacy", ask: "Please delete my account and data.",
    answer: "Ichha handles deletion and confirms first, because deletion also removes access to any purchased courses.",
    handoff: "Always: collect email." },
  { id: "A20", topic: "Payments", ask: "My payment didn't go through at checkout.",
    answer: "Try refreshing the checkout page, a different browser, or a different card.",
    handoff: "They were charged but didn't get access." },
  { id: "A21", topic: "Payments", ask: "Why was I charged a different amount in my currency?",
    answer: "Prices are in US dollars, so the bank converts them and may add a fee.",
    handoff: "They ask for a price adjustment." },
  { id: "A22", topic: "Not support", ask: "Podcast guest pitch / journal submission / business offer.",
    answer: "Thank them. Podcast guest ideas go to chitheads@embodiedphilosophy.com; Tarka Journal submissions to tarka@embodiedphilosophy.com. Other business proposals: thank them and say the team has noted it. Do NOT hand these off to Ichha.",
    handoff: "" },
  { id: "A23", topic: "Orders", ask: "Where is my physical order (book or journal)?",
    answer: "Ichha checks shipping. Tarka Journal print copies currently ship within the US only.",
    handoff: "Always: collect order number." },
];

export const HANDOFF_MESSAGE =
  "I've passed this to Ichha on our support team, along with everything you've shared here. She'll reply by email within 2 business days. We're a very small team of 4 people, so we really appreciate your patience.";

export function kbAsText() {
  return KB.map(
    (r) => `[${r.id}] ${r.topic} — Visitor asks: ${r.ask}\nAnswer: ${r.answer}${r.handoff ? `\nHand to Ichha when: ${r.handoff}` : ""}`
  ).join("\n\n");
}

function entryAsText(e) {
  return [
    `[${e.ID}] ${e.Topic}${e.Programs ? ` (${e.Programs})` : ""}${e.Platform ? ` [${e.Platform}]` : ""} — Visitor asks: ${e.Question}`,
    e["Other phrasings"] ? `Also asked as: ${e["Other phrasings"]}` : null,
    `Answer: ${e["Public answer"]}`,
    e["Ether notes"] ? `Notes for you (never quote to visitors): ${e["Ether notes"]}` : null,
    e["Hand to Ichha when"] ? `Hand to Ichha when: ${e["Hand to Ichha when"]}` : null,
  ].filter(Boolean).join("\n");
}

// Cached per server instance for 5 minutes, so edits reach Ether within minutes.
// Order of trust: the answers database (live answers only) → the old sheet → the built-in copy above.
let cache = { at: 0, value: null };
const TTL = 5 * 60 * 1000;

export async function loadKb() {
  if (cache.value && Date.now() - cache.at < TTL) return cache.value;
  let value = { text: kbAsText(), handoffMessage: HANDOFF_MESSAGE, source: "fallback", count: KB.length };
  let fromDb = null;
  if (kbDbConfigured()) {
    try {
      const entries = await dbEntries(["live"]);
      const handoff = entries.find((e) => e.Topic === "Handoff");
      const answers = entries.filter((e) => e.Topic !== "Handoff" && e.Question && e["Public answer"]);
      if (answers.length) {
        fromDb = { text: answers.map(entryAsText).join("\n\n"), handoffMessage: (handoff && handoff["Public answer"]) || HANDOFF_MESSAGE, source: "database", count: answers.length };
      } else {
        console.warn("The answers database has no live answers yet; trying the sheet.");
      }
    } catch (e) {
      console.error("Answers database unreachable; trying the sheet.", e.message);
      if (cache.value && cache.value.source === "database") return cache.value; // keep the last good copy
    }
  }
  if (fromDb) value = fromDb;
  else if (bridgeConfigured()) {
    try {
      const statuses = process.env.KB_STATUSES || "Approved,Live";
      const want = statuses.split(",").map((x) => x.trim().toLowerCase());
      const entries = rowsToObjects(await sheetGet("kb", "Entries!A1:O400")).filter((e) => want.includes(String(e.Status).trim().toLowerCase()));
      const handoff = (entries || []).find((e) => e.Topic === "Handoff");
      const answers = (entries || []).filter((e) => e.Topic !== "Handoff" && e.Question && e["Public answer"]);
      if (answers.length) {
        value = {
          text: answers.map(entryAsText).join("\n\n"),
          handoffMessage: (handoff && handoff["Public answer"]) || HANDOFF_MESSAGE,
          source: "sheet",
          count: answers.length,
        };
      } else {
        console.warn(`KB sheet returned no entries with status ${statuses}; using the fallback copy.`);
      }
    } catch (e) {
      console.error("KB sheet unreachable; using the fallback copy.", e);
      if (cache.value) return cache.value; // keep the last good sheet copy
    }
  }
  cache = { at: Date.now(), value };
  return value;
}
