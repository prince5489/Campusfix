import type { TicketPriority } from "./enums.js";

export interface ClassificationResult {
  title: string;
  summary: string;
  categorySlug: string;
  categoryLabel: string;
  departmentCode: string;
  priority: TicketPriority;
  locationClues: string[];
  source: "gemini" | "ollama" | "rule-based";
}

interface RulePattern {
  slug: string;
  label: string;
  departmentCode: string;
  keywords: RegExp;
  defaultPriority: TicketPriority;
}

export const CATEGORY_RULES: RulePattern[] = [
  {
    slug: "plumbing-water",
    label: "Plumbing & Water Leakage",
    departmentCode: "PLUMB",
    keywords: /पानी|नल|पाइप|रिसाव|\b(water|leak|leakage|tap|pipe|flush|drain|seepage|pani|paani|nal|cooler|drinking)\b/i,
    defaultPriority: "HIGH",
  },
  {
    slug: "electrical",
    label: "Electrical & Lighting",
    departmentCode: "ELEC",
    keywords: /बिजली|पंखा|पंखे|बल्ब|चिंगारी|स्विच|लाइट|सॉकेट|तार|\b(electric|electrical|electricity|switch(es)?|sockets?|lights?|fans?|bulbs?|tube|power|short|circuit|spark(s|ing)?|shock|wires?|wiring|bijli|pankha|panel|breaker)\b/i,
    defaultPriority: "HIGH",
  },
  {
    slug: "network-it",
    label: "Wi-Fi & Network / IT",
    departmentCode: "IT",
    keywords: /इंटरनेट|वाई-फाई|\b(wifi|wi-fi|internet|network|lan|router|projector|computer|pc|printer|system|server|login|bandwidth)\b/i,
    defaultPriority: "MEDIUM",
  },
  {
    slug: "hvac-ac",
    label: "Air Conditioning & HVAC",
    departmentCode: "HVAC",
    keywords: /\b(ac|a\.c|air condition|cooling|ventilation|thermostat|chiller|exhaust|garmi)\b/i,
    defaultPriority: "MEDIUM",
  },
  {
    slug: "cleaning-sanitation",
    label: "Cleaning & Sanitation",
    departmentCode: "HK",
    keywords: /सफाई|कचरा|गंदगी|\b(dirty|clean|garbage|trash|smell|stain|toilet|sanitation|housekeeping|ganda|safai|kachra|dustbin)\b/i,
    defaultPriority: "MEDIUM",
  },
  {
    slug:"food",label:"Food and mess",departmentCode:"FOOD",
    keywords:/खाना|भोजन|मेस|नाश्ता|\b(food|meal|breakfast|lunch|dinner|mess hall|khana|canteen)\b/i,defaultPriority:"MEDIUM"
  },
  {
    slug:"laundry",label:"Laundry",departmentCode:"LAUNDRY",
    keywords:/कपड़े|वॉशिंग|लॉन्ड्री|\b(laundry|washing machine|dryer|washer)\b/i,defaultPriority:"MEDIUM"
  },
  {
    slug: "furniture-civil",
    label: "Furniture & Infrastructure",
    departmentCode: "CIVIL",
    keywords: /\b(chair|desk|bench|table|door|window|lock|glass|crack|wall|ceiling|floor|tile|kursi|darwaza|khidki|elevator|lift)\b/i,
    defaultPriority: "LOW",
  },
  {
    slug: "lab-equipment",
    label: "Laboratory Equipment",
    departmentCode: "LAB",
    keywords: /\b(lab|laboratory|oscilloscope|microscope|centrifuge|instrument|equipment|apparatus|chemical|fume)\b/i,
    defaultPriority: "MEDIUM",
  },
  {
    slug: "security-safety",
    label: "Security & Safety",
    departmentCode: "SEC",
    keywords: /आग|धुआं|सुरक्षा|\b(security|cctv|camera|fire|alarm|extinguisher|gate|unsafe|emergency|hazard|smoke|aag)\b/i,
    defaultPriority: "CRITICAL",
  },
];

const URGENCY_CRITICAL = /आग|धुआं|चिंगारी|sparking|\b(spark|shock|fire|smoke|aag|flood|emergency|hazard|unsafe|short circuit|lift stuck|gas leak)\b/i;
const URGENCY_HIGH = /\b(urgent|broken|leak|leakage|no water|no power|overflow|blocked|band hai|tut gaya|kharab)\b/i;
const LOCATION_CLUE_PATTERN =
  /\b(hostel\s*[a-z0-9]?|block\s*[a-z0-9]?|room\s*[a-z0-9-]+|lab\s*[a-z0-9-]*|library|cafeteria|canteen|washroom|bathroom|corridor|ground floor|first floor|second floor|third floor|1st floor|2nd floor|3rd floor|floor\s*\d+|water cooler|main building)\b/gi;

/**
 * Deterministic rule-based classifier supporting English and Hinglish/Hindi cues.
 * Used when GEMINI_API_KEY is unconfigured or if the AI provider is unreachable.
 */
export function classifyComplaintDeterministic(rawText: string): ClassificationResult {
  const cleaned = rawText.replace(/\s+/g, " ").trim();

  let matched: RulePattern = {
    slug: "general-maintenance",
    label: "General Maintenance",
    departmentCode: "GEN",
    keywords: /.*/,
    defaultPriority: "MEDIUM",
  };

  let bestScore = 0;
  for (const rule of CATEGORY_RULES) {
    const matches = cleaned.match(new RegExp(rule.keywords.source, "gi"));
    const score = matches ? matches.length : 0;
    if (score > bestScore) {
      bestScore = score;
      matched = rule;
    }
  }

  let priority: TicketPriority = matched.defaultPriority;
  if (URGENCY_CRITICAL.test(cleaned)) {
    priority = "CRITICAL";
  } else if (URGENCY_HIGH.test(cleaned) && priority === "LOW") {
    priority = "HIGH";
  }

  const clueSet = new Set<string>();
  const rawClues = cleaned.match(LOCATION_CLUE_PATTERN) ?? [];
  for (const clue of rawClues) {
    clueSet.add(clue.trim());
  }

  const words = cleaned.split(" ").filter(Boolean);
  const shortTitle =
    words.length <= 10 ? cleaned : `${words.slice(0, 10).join(" ")}...`;
  const summary =
    cleaned.length <= 180 ? cleaned : `${cleaned.slice(0, 177).trim()}...`;

  return {
    title: shortTitle.charAt(0).toUpperCase() + shortTitle.slice(1),
    summary,
    categorySlug: matched.slug,
    categoryLabel: matched.label,
    departmentCode: matched.departmentCode,
    priority,
    locationClues: Array.from(clueSet),
    source: "rule-based",
  };
}

/**
 * Lightweight token Jaccard similarity for duplicate complaint matching.
 */
export function computeTextSimilarity(a: string, b: string): number {
  const stopWords = new Set([
    "the", "is", "in", "at", "on", "of", "and", "to", "a", "an", "for", "ka", "ki", "ke", "hai", "ho", "raha", "rahi", "par", "se", "me", "mein", "not", "very",
  ]);
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !stopWords.has(w))
    );

  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Number((intersection / union).toFixed(3));
}
