import { NextResponse } from "next/server";
import { searchEvents, translateTitlesToEnglish } from "@/lib/valyu";
import { isSelfHostedMode } from "@/lib/app-mode";
import { classifyEvent } from "@/lib/ai-classifier";
import { generateEventId } from "@/lib/utils";
import { extractKeywords, extractEntities } from "@/lib/event-classifier";
import type { ThreatEvent } from "@/types";

export const dynamic = "force-dynamic";

// 12 queries — GDELT enforces ~1 req/5s per IP. 12 × 5.5s = ~66s total.
// Fetched in the background so route handlers always return instantly from cache.
const THREAT_QUERIES = [
  "Ukraine Russia war military offensive 2026",
  "Israel Hamas Gaza conflict airstrike ceasefire",
  "Iran nuclear military strike escalation",
  "earthquake tsunami flood volcano disaster",
  "terrorism bombing attack security threat",
  "military coup political crisis civil war unrest",
  "North Korea Taiwan China South China Sea military",
  "wildfire hurricane typhoon cyclone storm disaster",
  "cyberattack hacking ransomware data breach critical infrastructure",
  "maritime piracy shipping attack Red Sea Houthi hijack",
  "sanctions diplomatic crisis trade war economic collapse",
  "disease outbreak epidemic health emergency 2026",
];

interface EventCache {
  events: ThreatEvent[];
  timestamp: number;
}
let eventCache: EventCache | null = null;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

// Background refresh — runs outside the request/response cycle
let isRefreshing = false;

async function backgroundRefresh(queries: string[] = THREAT_QUERIES, accessToken?: string): Promise<void> {
  if (isRefreshing) return;
  isRefreshing = true;
  try {
    const startDate = getStartDate();
    const allResults = await fetchQueriesSequentially(queries, { maxResults: 20, accessToken, startDate });
    const translatedResults = await translateNonEnglish(allResults);
    const sortedEvents = await processSearchResults(translatedResults);
    if (queries === THREAT_QUERIES) {
      eventCache = { events: sortedEvents, timestamp: Date.now() };
      console.log(`[events] Cache refreshed: ${sortedEvents.length} events`);
    }
  } catch (err) {
    console.error("[events] Background refresh error:", err);
  } finally {
    isRefreshing = false;
  }
}

// Kick off cache population on module load (10s delay avoids startup rate-limit clash)
// and refresh every 15 minutes after that
if (isSelfHostedMode()) {
  setTimeout(backgroundRefresh, 10_000);
  setInterval(backgroundRefresh, CACHE_TTL_MS);
}

type RawResult = { title: string; url: string; content: string; publishedDate?: string; source?: string; language?: string };

// Sequential GDELT fetching with delay to respect rate limit
async function fetchQueriesSequentially(
  queries: string[],
  options: { maxResults?: number; accessToken?: string; startDate?: string }
): Promise<RawResult[]> {
  const allResults: RawResult[] = [];

  for (let i = 0; i < queries.length; i++) {
    const result = await searchEvents(queries[i], options);
    allResults.push(...result.results);
    // Respect GDELT's rate limit: wait 5.5s between requests (skip delay after last)
    if (i < queries.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 5500));
    }
  }

  return allResults;
}

// Translate all non-English titles to English in batches of 20
async function translateNonEnglish(results: RawResult[]): Promise<RawResult[]> {
  const nonEnglishIndexes = results
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.language && r.language !== "English");

  if (nonEnglishIndexes.length === 0) return results;

  const translated = [...results];
  const batchSize = 20;

  for (let b = 0; b < nonEnglishIndexes.length; b += batchSize) {
    const batch = nonEnglishIndexes.slice(b, b + batchSize);
    const items = batch.map(({ r }) => ({ title: r.title, language: r.language || "unknown" }));
    const englishTitles = await translateTitlesToEnglish(items);
    batch.forEach(({ i }, idx) => {
      translated[i] = {
        ...translated[i],
        title: englishTitles[idx],
        content: englishTitles[idx],
        language: "English",
      };
    });
  }

  return translated;
}

function getStartDate(): string {
  const date = new Date();
  date.setDate(date.getDate() - 7);
  return date.toISOString().split("T")[0];
}

// Clean boilerplate from content
function cleanContent(text: string): string {
  return text
    .replace(/skip to (?:main |primary )?content/gi, "")
    .replace(/keyboard shortcuts?/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Filter out non-news sources and generic pages
const BLOCKED_DOMAINS = [
  "wikipedia.org",
  "brighteon.com",
  "fortinet.com",
  "cisa.gov",
];

const GENERIC_TITLE_PATTERNS = [
  /\| topic$/i,
  /\| homeland security$/i,
  /\| fortinet$/i,
  /^natural disasters$/i,
  /^countering terrorism$/i,
  /^maritime piracy:/i,
  /^assessment of global/i,
  /^recent cyber attacks in \d{4}/i,
];

// Validate location is real (not garbage text)
function isValidLocation(location: { placeName?: string; country?: string }): boolean {
  const name = location.placeName || location.country || "";
  // Skip if contains non-Latin scripts that aren't common (Arabic, Chinese, etc are ok)
  // But garbage like "گۆپاڵ" or "Routes" should be filtered
  if (name.length < 2) return false;
  if (name.toLowerCase() === "routes") return false;
  if (/^[a-z\s]+$/i.test(name) && name.length < 3) return false;
  // Check for suspiciously short or generic names
  if (["unknown", "global", "worldwide", "n/a"].includes(name.toLowerCase())) return false;
  return true;
}

// Threat level priority for sorting
const THREAT_LEVEL_PRIORITY: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

async function processSearchResults(
  results: Array<{ title: string; url: string; content: string; publishedDate?: string; source?: string }>
): Promise<ThreatEvent[]> {
  // Pre-filter results before processing
  const filteredResults = results.filter((result) => {
    // Skip blocked domains
    const url = result.url.toLowerCase();
    if (BLOCKED_DOMAINS.some((domain) => url.includes(domain))) {
      return false;
    }
    // Skip generic informational pages
    const title = result.title;
    if (GENERIC_TITLE_PATTERNS.some((pattern) => pattern.test(title))) {
      return false;
    }
    return true;
  });

  // Deduplicate by URL before processing (faster than after)
  const seenUrls = new Set<string>();
  const uniqueResults = filteredResults.filter((result) => {
    // Normalize URL (remove query params, trailing slashes)
    const normalizedUrl = result.url.split("?")[0].replace(/\/$/, "").toLowerCase();
    if (seenUrls.has(normalizedUrl)) return false;
    seenUrls.add(normalizedUrl);
    return true;
  });

  // Process sequentially — required so Groq's per-call throttle (27 req/min) is respected.
  const eventsWithLocations: (ThreatEvent | null)[] = [];
  for (const result of uniqueResults) {
    const cleanedTitle = cleanContent(result.title);
    const cleanedContent = cleanContent(result.content);
    const fullText = `${cleanedTitle} ${cleanedContent}`;

    const classification = await classifyEvent(cleanedTitle, cleanedContent);

    if (!classification.location || !isValidLocation(classification.location)) {
      eventsWithLocations.push(null);
      continue;
    }

    eventsWithLocations.push({
      id: generateEventId(),
      title: cleanedTitle,
      summary: cleanedContent.slice(0, 500),
      category: classification.category,
      threatLevel: classification.threatLevel,
      location: classification.location,
      timestamp: result.publishedDate || new Date().toISOString(),
      source: result.source || "web",
      sourceUrl: result.url,
      entities: extractEntities(fullText),
      keywords: extractKeywords(fullText),
      rawContent: cleanedContent,
    });
  }

  const validEvents = eventsWithLocations.filter(
    (event): event is ThreatEvent => event !== null
  );

  // Deduplicate by exact title AND by fuzzy similarity (same story from different sources)
  const uniqueEvents: ThreatEvent[] = [];
  const seenTitles = new Set<string>();
  const seenFingerprints = new Set<string>();

  for (const event of validEvents) {
    // Exact title match
    if (seenTitles.has(event.title)) continue;
    seenTitles.add(event.title);

    // Fuzzy fingerprint: extract key words from title, sort, join
    const words = event.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .split(/\s+/)
      .filter((w) => w.length > 3)
      .sort()
      .slice(0, 5)
      .join("|");
    const locationKey = `${event.location.country || ""}`.toLowerCase();
    const fingerprint = `${words}::${locationKey}`;

    if (seenFingerprints.has(fingerprint)) continue;
    seenFingerprints.add(fingerprint);

    uniqueEvents.push(event);
  }

  // Sort by threat level first, then by date
  return uniqueEvents.sort((a, b) => {
    const priorityA = THREAT_LEVEL_PRIORITY[a.threatLevel] ?? 5;
    const priorityB = THREAT_LEVEL_PRIORITY[b.threatLevel] ?? 5;
    if (priorityA !== priorityB) {
      return priorityA - priorityB;
    }
    const dateA = new Date(a.timestamp).getTime();
    const dateB = new Date(b.timestamp).getTime();
    return dateB - dateA;
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const accessToken = searchParams.get("accessToken");
  const forceRefresh = searchParams.get("refresh") === "1";

  const selfHosted = isSelfHostedMode();
  if (!selfHosted && !accessToken) {
    return NextResponse.json(
      { error: "Authentication required", requiresReauth: true },
      { status: 401 }
    );
  }

  // Trigger background refresh if stale or forced
  if (forceRefresh || !eventCache || Date.now() - eventCache.timestamp >= CACHE_TTL_MS) {
    backgroundRefresh();
  }

  if (!eventCache) {
    return NextResponse.json({ events: [], count: 0, loading: true, timestamp: new Date().toISOString() });
  }

  return NextResponse.json({
    events: eventCache.events,
    count: eventCache.events.length,
    cached: true,
    loading: isRefreshing,
    timestamp: new Date(eventCache.timestamp).toISOString(),
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { queries, accessToken } = body;

    const selfHosted = isSelfHostedMode();

    if (!selfHosted && !accessToken) {
      return NextResponse.json(
        { error: "Authentication required", requiresReauth: true },
        { status: 401 }
      );
    }

    const isDefaultQueries = !queries || !Array.isArray(queries) || queries.length === 0;

    // For default queries, always return from background cache (never block)
    if (isDefaultQueries || queries.join() === THREAT_QUERIES.join()) {
      if (!eventCache || Date.now() - eventCache.timestamp >= CACHE_TTL_MS) {
        backgroundRefresh();
      }
      if (!eventCache) {
        return NextResponse.json({ events: [], count: 0, loading: true, timestamp: new Date().toISOString() });
      }
      return NextResponse.json({
        events: eventCache.events,
        count: eventCache.events.length,
        cached: true,
        loading: isRefreshing,
        timestamp: new Date(eventCache.timestamp).toISOString(),
      });
    }

    // Custom query — run it inline (user explicitly requested specific search)
    const tokenToUse = selfHosted ? undefined : accessToken;
    const customQueries = queries.slice(0, 3); // cap at 3 to limit wait time
    const startDate = getStartDate();
    const allResults = await fetchQueriesSequentially(customQueries, {
      maxResults: 20,
      accessToken: tokenToUse || undefined,
      startDate,
    });
    const translatedResults = await translateNonEnglish(allResults);
    const sortedEvents = await processSearchResults(translatedResults);

    return NextResponse.json({
      events: sortedEvents,
      count: sortedEvents.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Error fetching events:", error);
    return NextResponse.json(
      { error: "Failed to fetch events" },
      { status: 500 }
    );
  }
}
