# CampusFix

CampusFix helps students report and track repairs in PGs, hostels, institutes and shared housing. Each property manages its own team and complaint queue. Students can switch places with one account.

## How a repair works

1. **Report.** Type a description, dictate it in Hindi or English, or scan a room QR code to fill in the location. Add a photo or PDF if needed. A student can queue a text report offline and select **Sync Now** after reconnecting.
2. **Review.** AI suggests a title, category and priority. The student can edit them before submission. Rule-based classification works without a model service.
3. **Assign.** The API matches the selected category with an on-duty technician at the same property. It checks workload and prior rejections, then prioritizes urgent requests and breaks ties by age. PostgreSQL row locks serialize automatic assignment for each place.
4. **Repair.** The technician accepts or declines, records progress, and submits evidence. A manager can reassign work and monitor overdue repairs.
5. **Verify.** The student can confirm the fix, rate it or reopen the complaint. Students can permanently delete their own complaints after confirmation.

## Run locally

Use Node.js 22, npm and Docker Compose v2. Run these commands from the repository root on a fresh clone. The setup script generates private local configuration and refuses to overwrite existing files.

```sh
git clone https://github.com/prince5489/Campusfix.git
cd Campusfix
npm ci
node scripts/setup-local.mjs
docker compose up -d --wait postgres redis
npm run build:shared
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
```

Use the seed command only with a disposable development database. Start the API and web app in separate terminals.

```sh
npm run dev:api
```

```sh
npm run dev:web
```

Open [CampusFix](http://localhost:3000), [API health](http://localhost:4000/api/v1/health) or [Swagger UI](http://localhost:4000/api/v1/docs).

### Try the demo

Select a role under **Try a demo account** and enter the generated `SEED_DEMO_PASSWORD` from your local `apps/api/.env`. Use `SEED_JOIN_CODE` for student registration. The role picker fills only the demo email. Keep credentials out of screenshots and commits.

For a complete demo, use separate browser profiles for each role. In **Place setup → Technician specialties**, select the repair category for a technician. As the technician, select **Go on duty** for an eight-hour window. Submit a matching report as a student. If nobody is available, the ticket stays open for a manager or the next eligible technician.

## Architecture

```mermaid
flowchart LR
  Web[Next.js + React] -->|REST| API[Express API]
  API -->|Live updates via SSE| Web
  API --> DB[(PostgreSQL via Prisma)]
  API --> Queue[Redis + BullMQ]
  Queue --> Worker[Deadline worker]
  Worker --> DB
  API --> Files[Private disk or S3]
  API --> AI[Whisper and Ollama]
  API --> Mail[SMTP or simulation]
```

| Directory | Responsibility |
| --- | --- |
| `apps/web` | Next.js App Router, TypeScript, Tailwind, TanStack Query, QR scanner and dashboards |
| `apps/api` | Express routes, membership and ownership checks, notifications, scheduling and file storage |
| `apps/api/prisma` | Schema, migrations and development seed data |
| `packages/shared` | Zod validation, ticket transitions, priorities and classification rules |
| `scripts` | Local configuration and optional preview utilities |

## Optional integrations

Edit the private API environment file and restart the API. See [.env.example](.env.example) for variable names.

| Service | Configuration |
| --- | --- |
| Speech | Set `WHISPER_BIN`, `WHISPER_MODEL` and optionally `WHISPER_HINDI_MODEL`. Browser recognition depends on device support. Camera and microphone require localhost or HTTPS. |
| Classification | Set `OLLAMA_URL` and install the configured model, or configure Gemini. The default rules need no API key. |
| Attachments | Private disk by default. For S3-compatible storage, configure endpoint, region, bucket and credentials, then select `STORAGE_MODE=s3`. |
| Email | Simulation by default. Use `EMAIL_MODE=smtp` and configure the SMTP server for delivery. |
| Deadlines | Redis and BullMQ run delayed resolution checks. Overdue tickets trigger manager alerts. |

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Browser tests expect running services. Seeded preview tests require `CAMPUSFIX_DEMO=1`, `BASE_URL`, `PREVIEW_API` ending in `/api/v1/`, and the seed variables in the test environment. The optional local integration suite uses separate preview ports, local SMTP, S3-compatible storage, Redis and speech fixtures. Run it only on disposable data.

## Before deployment

Use dedicated production credentials, HTTPS, secure cookies, restricted CORS and private storage. Never seed a public deployment with demo accounts. Keep secrets server-side. Only public configuration belongs in `NEXT_PUBLIC_*` variables. Local configuration, recordings, uploads, model weights and database files are excluded from version control.
