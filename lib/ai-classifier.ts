import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";
import type { EventCategory, ThreatLevel, GeoLocation } from "@/types";
import { geocodeLocation, extractLocationsFromText } from "./geocoding";
import {
  classifyCategory as keywordClassifyCategory,
  classifyThreatLevel as keywordClassifyThreatLevel,
} from "./event-classifier";

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4.1-nano";
const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const groq = GROQ_API_KEY
  ? new OpenAI({ apiKey: GROQ_API_KEY, baseURL: "https://api.groq.com/openai/v1" })
  : null;

// Groq free tier: 30 req/min. Throttle to 27/min (2.2s between calls).
let lastGroqCallTime = 0;

// Zod schema for structured event classification
const EventClassificationSchema = z.object({
  category: z.enum([
    "conflict",
    "protest",
    "disaster",
    "diplomatic",
    "economic",
    "terrorism",
    "cyber",
    "health",
    "environmental",
    "military",
    "crime",
    "piracy",
    "infrastructure",
    "commodities",
  ]).describe("The primary category of the event"),
  threatLevel: z.enum(["critical", "high", "medium", "low", "info"]).describe(
    "Severity level: critical (imminent danger, mass casualties), high (significant threat), medium (developing situation), low (minor/contained), info (routine update)"
  ),
  primaryLocation: z.string().describe(
    "The MOST SPECIFIC geographic location possible. Prioritize: exact address/landmark > neighborhood/district > city > region > country. Examples: 'Kharkiv, Ukraine' not 'Ukraine', 'Gaza City' not 'Gaza Strip', 'Port of Hodeidah, Yemen' not 'Yemen'."
  ),
  city: z.string().nullable().describe(
    "The city or town name if identifiable, null otherwise"
  ),
  region: z.string().nullable().describe(
    "The state, province, or region if identifiable, null otherwise"
  ),
  country: z.string().nullable().describe(
    "The country where the event is occurring, if identifiable"
  ),
});

type EventClassification = z.infer<typeof EventClassificationSchema>;

export interface ClassificationResult {
  category: EventCategory;
  threatLevel: ThreatLevel;
  location: GeoLocation | null;
}

const CLASSIFICATION_SYSTEM_PROMPT = `You are an intelligence analyst classifying global events. Return JSON with these exact fields:
{
  "category": one of: conflict|protest|disaster|diplomatic|economic|terrorism|cyber|health|environmental|military|crime|piracy|infrastructure|commodities,
  "threatLevel": one of: critical|high|medium|low|info,
  "primaryLocation": "most specific place name (city preferred over country)",
  "city": "city/town name or null",
  "region": "state/province/region or null",
  "country": "country name or null"
}

Threat levels: critical=mass casualties/WMD, high=major active threat, medium=developing situation, low=minor/contained, info=routine.
Location: always extract the most specific place mentioned. City is better than country.`;

async function classifyWithOpenAI(
  title: string,
  content: string
): Promise<EventClassification | null> {
  if (!openai) return null;

  try {
    const completion = await openai.chat.completions.parse({
      model: OPENAI_MODEL,
      messages: [
        { role: "system", content: CLASSIFICATION_SYSTEM_PROMPT },
        { role: "user", content: `Headline: ${title}\n\nContent: ${content.slice(0, 1000)}` },
      ],
      response_format: zodResponseFormat(EventClassificationSchema, "event_classification"),
      max_tokens: 200,
      temperature: 0,
    });

    const message = completion.choices[0]?.message;
    if (message?.parsed) return message.parsed;
    return null;
  } catch (error) {
    console.error("OpenAI classification error:", error);
    return null;
  }
}

async function classifyWithGroq(
  title: string,
  content: string
): Promise<EventClassification | null> {
  if (!groq) return null;

  // Throttle: enforce minimum 2.2s between calls (≤27 req/min, under the 30/min free limit)
  const wait = 2200 - (Date.now() - lastGroqCallTime);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGroqCallTime = Date.now();

  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.1-8b-instant",
      messages: [
        { role: "system", content: CLASSIFICATION_SYSTEM_PROMPT },
        { role: "user", content: `Headline: ${title}\n\nContent: ${content.slice(0, 800)}` },
      ],
      response_format: { type: "json_object" },
      max_tokens: 200,
      temperature: 0,
    });

    const text = completion.choices[0]?.message?.content;
    if (!text) return null;

    const data = JSON.parse(text);
    return EventClassificationSchema.parse(data);
  } catch {
    return null;
  }
}

async function geocodeAiResult(aiResult: EventClassification): Promise<GeoLocation | null> {
  let location: GeoLocation | null = null;

  if (aiResult.city && aiResult.country) {
    const cityQuery = aiResult.region
      ? `${aiResult.city}, ${aiResult.region}, ${aiResult.country}`
      : `${aiResult.city}, ${aiResult.country}`;
    location = await geocodeLocation(cityQuery);
  }
  if (!location && aiResult.primaryLocation) {
    location = await geocodeLocation(aiResult.primaryLocation);
  }
  if (!location && aiResult.region && aiResult.country) {
    location = await geocodeLocation(`${aiResult.region}, ${aiResult.country}`);
  }
  if (!location && aiResult.country) {
    location = await geocodeLocation(aiResult.country);
  }
  return location;
}

/**
 * Classify an event: keywords first (fast), then OpenAI/Groq only when keywords fail to find a location.
 * Groq calls are throttled to ≤27 req/min; callers must process events SEQUENTIALLY to honor the throttle.
 */
export async function classifyEvent(
  title: string,
  content: string
): Promise<ClassificationResult> {
  const fullText = `${title} ${content}`;

  // Step 1: Keyword classification (instant, no API calls)
  const category = keywordClassifyCategory(fullText);
  const threatLevel = keywordClassifyThreatLevel(fullText);

  // Step 2: Try to find location via known-location dictionary + regex
  const locationCandidates = extractLocationsFromText(fullText);
  let location: GeoLocation | null = null;
  for (const candidate of locationCandidates) {
    location = await geocodeLocation(candidate);
    if (location) break;
  }

  // Step 3: Location found — done (no AI needed)
  if (location) {
    return { category, threatLevel, location };
  }

  // Step 4: No location found by keywords — try OpenAI, then Groq
  const openaiResult = await classifyWithOpenAI(title, content);
  if (openaiResult) {
    return {
      category: openaiResult.category as EventCategory,
      threatLevel: openaiResult.threatLevel as ThreatLevel,
      location: await geocodeAiResult(openaiResult),
    };
  }

  const groqResult = await classifyWithGroq(title, content);
  if (groqResult) {
    return {
      category: groqResult.category as EventCategory,
      threatLevel: groqResult.threatLevel as ThreatLevel,
      location: await geocodeAiResult(groqResult),
    };
  }

  return { category, threatLevel, location: null };
}

/**
 * Check if AI classification is available
 */
export function isAIClassificationEnabled(): boolean {
  return !!openai;
}
