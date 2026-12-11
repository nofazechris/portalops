// The support inbox. Reads the same database as the server (DATABASE_URL in .env, otherwise the local SQLite file).
//
//   npm run support                              open messages
//   npm run support -- all                       every message
//   npm run support -- reply PO-XXXXXXXX "text"  answer: shown to the sender in the app, and emailed when email is set up
//   npm run support -- close PO-XXXXXXXX         close without answering
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadServiceEnv } from "../../packages/config/env.ts";
import { openStore } from "../../packages/database/store.ts";
import { createEmailSender } from "../../packages/email/index.ts";
import { supportReplyMessage } from "../../packages/email/templates.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
loadServiceEnv(ROOT);
// Messages come from strangers: strip control characters so none of them can drive the terminal.
const safe = (s: string) => s.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "");

const [command = "open", reference, ...rest] = process.argv.slice(2);
const store = await openStore(process.env.DATABASE_URL || process.env.PORTALOPS_DB_PATH || resolve(ROOT, "data/portalops.sqlite"));
try {
  if (command === "open" || command === "all") {
    const list = await store.listSupportRequests(command === "open" ? "open" : null);
    if (!list.length) console.log(command === "open" ? "No open messages." : "No messages yet.");
    for (const r of list.reverse()) {
      console.log(`\n${r.reference}  ${r.status}  ${r.createdAt}\n${safe(r.email)} · ${r.category} · ${safe(r.subject)}\n${safe(r.message)}`);
      if (r.reply) console.log(`  answered: ${safe(r.reply)}`);
    }
  } else if ((command === "reply" || command === "close") && reference) {
    const text = rest.join(" ").trim();
    if (command === "reply" && !text) throw new Error("Write the answer after the reference.");
    const r = await store.answerSupportRequest(reference, command === "reply" ? text : null, command === "reply" ? "answered" : "closed");
    if (!r) throw new Error(`No message with reference ${reference}.`);
    console.log(`${r.reference} is now ${r.status}.`);
    if (command === "reply") {
      const sender = createEmailSender(process.env, { production: true });
      const sent = sender.kind === "console" ? { ok: false, error: "email is not set up" } : await sender.send(supportReplyMessage(r.email, { reference: r.reference, subject: r.subject, reply: text }));
      console.log(sent.ok ? `Emailed to ${r.email}.` : `Not emailed (${sent.error}). Write to ${r.email} yourself; the answer also shows in the app if they were signed in.`);
    }
  } else {
    console.log('Use: npm run support [-- all | reply <reference> "text" | close <reference>]');
    process.exitCode = 1;
  }
} finally {
  await store.close();
}
