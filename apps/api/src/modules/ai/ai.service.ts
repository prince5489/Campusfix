import {
  CATEGORY_RULES,
  classifyComplaintDeterministic,
  type ClassificationResult,
} from "@campusfix/shared";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";

/**
 * Classifies complaint text (English or Hindi/Hinglish) using Google Gemini API
 * when GEMINI_API_KEY is configured, gracefully falling back to deterministic rules.
 */
export async function classifyComplaintWithAI(text: string): Promise<ClassificationResult> {
  const fallback = classifyComplaintDeterministic(text);
  if (!env.GEMINI_API_KEY && env.OLLAMA_URL) {
    try {
      const response = await fetch(new URL("/api/generate", env.OLLAMA_URL), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          model: env.OLLAMA_MODEL,
          stream: false,
          options: { temperature: 0, num_predict: 155, num_ctx: 2048 },
          prompt:
            "Summarize the reported maintenance issue as one short title in English, at most 8 words. Only mention facts in the report. Return JSON with category, priority and title. Report: " +
            JSON.stringify(text),
          format: {
            type: "object",
            properties: {
              category: {
                type: "string",
                enum:
                  fallback.categorySlug === "general-maintenance"
                    ? CATEGORY_RULES.map((r) => r.slug)
                    : [fallback.categorySlug],
              },
              priority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"] },
              title: { type: "string", minLength: 4, maxLength: 68 },
            },
            required: ["category", "priority", "title"],
          },
        }),
      });
      if (!response.ok) throw new Error("Local AI unavailable");
      const result = JSON.parse((await response.json()).response);
      const category = CATEGORY_RULES.find((rule) => rule.slug === result.category);
      if (!category || !["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(result.priority)) return fallback;
      return {
        ...fallback,
        source: "ollama",
        categorySlug: category.slug,
        categoryLabel: category.label,
        departmentCode: category.departmentCode,
        title: result.title.trim().slice(0, 150) || fallback.title,
        summary: result.title.trim() || fallback.summary,
        priority:
          fallback.priority === "CRITICAL"
            ? "CRITICAL"
            : fallback.priority === "HIGH" && result.priority !== "CRITICAL"
              ? "HIGH"
              : result.priority,
      };
    } catch {
      logger.warn("Local model unavailable or invalid, using rules");
      return fallback;
    }
  }
  if (!env.GEMINI_API_KEY) {
    return fallback;
  }

  try {
    const prompt = [
      "You are a campus maintenance triage assistant in India.",
      "Classify the following English, Hindi, or Hinglish complaint and return strict JSON ONLY with keys:",
      '{"title": string (<=10 words), "summary": string (<=180 chars), "categorySlug": one of ["plumbing-water","electrical","network-it","hvac-ac","cleaning-sanitation","furniture-civil","lab-equipment","security-safety"], "departmentCode": one of ["PLUMB","ELEC","IT","HVAC","HK","CIVIL","LAB","SEC"], "priority": one of ["LOW","MEDIUM","HIGH","CRITICAL"], "locationClues": string[]}.',
      `Complaint: ${text}`,
    ].join("\n");

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      },
    );

    if (!response.ok) {
      logger.warn("Gemini API returned non-OK status; using fallback", { status: response.status });
      return fallback;
    }

    const json = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as Partial<ClassificationResult>;
    return {
      title: parsed.title?.trim() || fallback.title,
      summary: parsed.summary?.trim() || fallback.summary,
      categorySlug: parsed.categorySlug || fallback.categorySlug,
      categoryLabel:
        fallback.categorySlug === parsed.categorySlug
          ? fallback.categoryLabel
          : (parsed.categorySlug ?? fallback.categoryLabel),
      departmentCode: parsed.departmentCode || fallback.departmentCode,
      priority: parsed.priority || fallback.priority,
      locationClues: Array.isArray(parsed.locationClues) ? parsed.locationClues : fallback.locationClues,
      source: "gemini",
    };
  } catch (err) {
    logger.warn("Gemini API call failed; using deterministic fallback", {
      error: err instanceof Error ? err.message : "unknown",
    });
    return fallback;
  }
}

export async function summarizeComplaintWithAI(text: string): Promise<{
  summary: string;
  source: ClassificationResult["source"];
}> {
  const result = await classifyComplaintWithAI(text);
  return { summary: result.summary, source: result.source };
}
