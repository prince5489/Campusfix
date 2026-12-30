import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { createServer } from "node:http";
import S3rver from "s3rver";

const host = "127.0.0.1";
const messages = [];
const smtp = new SMTPServer({
  disabledCommands: ["AUTH", "STARTTLS"],
  authOptional: true,
  size: 1024 * 1024,
  onData(stream, session, done) {
    simpleParser(stream).then((mail) => {
      messages.unshift({ to: mail.to?.text, subject: mail.subject, text: mail.text, date: new Date() });
      messages.length = Math.min(50, messages.length);
      done();
    }, done);
  },
});
smtp.listen(1026, host);
createServer((req, res) => {
  if (req.headers.host !== "127.0.0.1:8026" || req.method !== "GET" || req.url !== "/") {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(messages, null, 2));
}).listen(8026, host);
const storage = new S3rver({
  address: host,
  port: 4570,
  silent: true,
  directory: ".local/s3",
  vhostBuckets: false,
  configureBuckets: [{ name: "campusfix-preview" }],
});
await storage.run();
console.log("Preview SMTP inbox at http://127.0.0.1:8026 and S3 at http://127.0.0.1:4570");
