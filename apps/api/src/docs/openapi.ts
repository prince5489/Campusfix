export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "CampusFix API",
    version: "1.0.0",
    description:
      "Multi-tenant Smart Campus Operations & Maintenance REST API covering RBAC, QR reporting, Hindi/English AI triage, SLA escalation, verified resolution, SSE notifications, and anonymized public analytics.",
  },
  servers: [{ url: "/api/v1", description: "Version 1 API" }],
  paths: {
    "/health": { get: { summary: "Service health check", responses: { "200": { description: "OK" } } } },
    "/auth/register": { post: { summary: "Register user (optionally join organization)", responses: { "201": { description: "Created" } } } },
    "/auth/login": { post: { summary: "Login with Argon2id password check", responses: { "200": { description: "Authenticated" } } } },
    "/auth/refresh": { post: { summary: "Rotate refresh token", responses: { "200": { description: "Refreshed" } } } },
    "/auth/logout": { post: { summary: "Revoke refresh token and clear cookies", responses: { "200": { description: "Logged out" } } } },
    "/auth/me": { get: { summary: "Current authenticated profile & org context", responses: { "200": { description: "Profile" } } } },
    "/tickets": {
      get: { summary: "List tenant- & role-scoped tickets with pagination/filters", responses: { "200": { description: "Paginated tickets" } } },
      post: { summary: "Create ticket (supports idempotencyKey & qrToken)", responses: { "201": { description: "Ticket created" } } },
    },
    "/tickets/{id}": {
      parameters:[{name:"id",in:"path",required:true,schema:{type:"string"}}],
      delete:{
        summary:"Permanently delete a complaint as its student reporter",
        responses:{"200":{description:"Complaint deleted"},"403":{description:"Student role required"},"404":{description:"No matching complaint for this student"}}
      },
      get: { summary: "Authorized ticket details", responses: { "200": { description: "Ticket" }, "403": { description: "Forbidden" } } } },
    "/tickets/{id}/assign": { post: { summary: "Assign technician (Manager/Admin)", responses: { "200": { description: "Assigned" } } } },
    "/tickets/{id}/accept": { post: { summary: "Technician accepts assignment", responses: { "200": { description: "Acknowledged" } } } },
    "/tickets/{id}/start-work": { post: { summary: "Start repair work", responses: { "200": { description: "In progress" } } } },
    "/tickets/{id}/submit-resolution": { post: { summary: "Submit completion proof for verification", responses: { "200": { description: "Resolution pending" } } } },
    "/tickets/{id}/verify-resolution": { post: { summary: "Reporter approves (closes) or rejects (reopens)", responses: { "200": { description: "Updated" } } } },
    "/qr/{token}": { get: { summary: "Public QR location resolver (no private data)", responses: { "200": { description: "Location metadata" } } } },
    "/ai/voice": {get:{summary:"Check if local transcription is enabled", responses:{"200":{description:"Voice configuration"}}}},
    "/ai/transcribe": {post:{
      summary:"Transcribe mono 16 kHz signed 16-bit PCM",
      requestBody:{required:true,content:{"multipart/form-data":{schema:{
        type:"object", required:["audio"],properties:{audio:{type:"string",format:"binary"},language:{type:"string",enum:["hi-IN","en-IN"]}}
      }}}},
      responses:{"200":{description:"Editable transcript"},"429":{description:"Busy or rate limited"}}
    }},
    "/ai/classify-complaint": { post: { summary: "Hindi/English AI complaint triage (Ollama or Gemini with fallback)", responses: { "200": { description: "Classification" } } } },
    "/ai/find-similar": { post: { summary: "Privacy-safe duplicate complaint detection", responses: { "200": { description: "Similar tickets" } } } },
    "/ai/manager-assistant": { post: { summary: "Authorized org aggregate assistant", responses: { "200": { description: "Grounded answer" } } } },
    "/analytics/overview": { get: { summary: "Authorized org operational analytics", responses: { "200": { description: "Analytics" } } } },
    "/public/analytics": { get: { summary: "Anonymized public accountability dashboard", responses: { "200": { description: "Aggregates only" } } } },
    "/events/stream": { get: { summary: "Server-Sent Events real-time notification stream", responses: { "200": { description: "text/event-stream" } } } },
  },
};
