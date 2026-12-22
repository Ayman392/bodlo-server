import { GoogleGenAI, Type } from "@google/genai";
import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { Category } from "../categories/category.model.js";
import { Listing } from "../listings/listing.model.js";

interface GroundedListing {
  _id: string;
  id: string;
  title: string;
  description: string;
  price: number;
  condition: string;
  location: string;
  category: string;
  categorySlug: string;
  image: string;
  isFeatured: boolean;
  views: number;
}

interface AssistantModelOutput {
  reply: string;
  recommendedListingIds?: string[];
  followUps?: string[];
  suggestedPrompts?: string[];
}

interface HistoryTurn {
  role: "user" | "assistant" | "model";
  content?: string;
  text?: string;
}

const DEFAULT_FOLLOW_UPS = [
  "Compare top options",
  "Show cheaper alternatives",
  "How does SSLCommerz work?",
];

const GREETING_FOLLOW_UPS = [
  "Phones under ৳50,000 in Dhaka",
  "Study desks in Dhanmondi",
  "How do I become a verified seller?",
];

const BANGLADESH_LOCATIONS = [
  "mirpur",
  "dhanmondi",
  "uttara",
  "banani",
  "gulshan",
  "mohammadpur",
  "chattogram",
  "chittagong",
  "sylhet",
  "rajshahi",
  "khulna",
  "dhaka",
];

function getModelsToTry(): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  return Array.from(
    new Set([
      ...(configured ? [configured] : []),
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-2.5-flash",
      "gemini-2.0-flash",
    ])
  );
}

const SIMPLE_GREETING_PATTERN =
  /^(?:hi|hey|hello|heya|yo|hola|salam|assalam(?:u|o)?\s*alaikum|good\s*(?:morning|afternoon|evening)|how\s+are\s+you|thanks|thank\s+you|ok|okay|sup)[\s!.,?]*$/i;

const FOLLOW_UP_PATTERN =
  /\b(?:which\s+one|cheapest|most\s+expensive|best\s+value|compare|first\s+two|second|third|those|these|them|fair\s+deal|tell\s+me\s+more)\b/i;

function isSimpleGreeting(message: string): boolean {
  const trimmed = message.trim();
  return trimmed.length <= 40 && SIMPLE_GREETING_PATTERN.test(trimmed);
}

function getErrorMeta(error: unknown): { status?: number | string; message: string } {
  const errObj = error as
    | { status?: number; statusCode?: number; code?: string; message?: string }
    | undefined;
  return {
    status: errObj?.status ?? errObj?.statusCode ?? errObj?.code,
    message: errObj?.message ?? String(error),
  };
}

let cachedGenAiClient: GoogleGenAI | null = null;
let cachedApiKey = "";

function getGenAI(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || env.gemini.apiKey || "").trim();
  if (!apiKey) return null;
  if (!cachedGenAiClient || cachedApiKey !== apiKey) {
    cachedGenAiClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedGenAiClient;
}

function buildGeminiContents(
  history: HistoryTurn[],
  currentMessage: string
): Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> {
  const sanitized: Array<{ role: "user" | "model"; text: string }> = [];

  for (const turn of history.slice(-8)) {
    const role: "user" | "model" | null =
      turn.role === "user"
        ? "user"
        : turn.role === "assistant" || turn.role === "model"
          ? "model"
          : null;
    const text = (turn.text ?? turn.content ?? "").trim();
    if (!role || !text) continue;

    // Gemini contents must begin with a user turn
    if (sanitized.length === 0 && role === "model") continue;

    // Merge consecutive same-role turns so roles strictly alternate
    const prev = sanitized[sanitized.length - 1];
    if (prev && prev.role === role) {
      prev.text = `${prev.text}\n${text}`;
    } else {
      sanitized.push({ role, text });
    }
  }

  const trimmedMessage = currentMessage.trim();
  if (trimmedMessage) {
    const prev = sanitized[sanitized.length - 1];
    if (prev && prev.role === "user") {
      prev.text = `${prev.text}\n${trimmedMessage}`;
    } else {
      sanitized.push({ role: "user", text: trimmedMessage });
    }
  }

  return sanitized.map((entry) => ({
    role: entry.role,
    parts: [{ text: entry.text }],
  }));
}

function parseAssistantJson(
  rawText: string,
  defaultFollowUps: string[]
): AssistantModelOutput {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!stripped) {
    return {
      reply:
        "I couldn't generate a response right now. Please try rephrasing your question.",
      recommendedListingIds: [],
      followUps: defaultFollowUps,
    };
  }

  try {
    const candidate = JSON.parse(stripped) as Partial<AssistantModelOutput>;
    const rawFollowUps = Array.isArray(candidate.followUps)
      ? candidate.followUps
      : Array.isArray(candidate.suggestedPrompts)
        ? candidate.suggestedPrompts
        : [];

    return {
      reply:
        typeof candidate.reply === "string" && candidate.reply.trim()
          ? candidate.reply.trim()
          : stripped,
      recommendedListingIds: Array.isArray(candidate.recommendedListingIds)
        ? candidate.recommendedListingIds.filter(
            (id): id is string => typeof id === "string"
          )
        : [],
      followUps: rawFollowUps
        .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
        .slice(0, 3),
    };
  } catch {
    // Inner try/catch: return raw text as reply instead of failing the request
    return {
      reply: stripped,
      recommendedListingIds: [],
      followUps: defaultFollowUps,
    };
  }
}

function extractBudgetMax(message: string): number | null {
  const lower = message.toLowerCase().replace(/,/g, "");
  const patterns = [
    /(?:under|below|max|within|less than|upto|up to|budget)\s*(?:৳|bdt|tk\.?)?\s*(\d+(?:\.\d+)?)\s*(k)?/i,
    /(?:৳|bdt|tk\.?)\s*(\d+(?:\.\d+)?)\s*(k)?/i,
  ];

  for (const pattern of patterns) {
    const match = lower.match(pattern);
    if (match?.[1]) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > 0) {
        return match[2] === "k" ? value * 1000 : value;
      }
    }
  }
  return null;
}

function extractLocationHint(message: string): string | null {
  const lower = message.toLowerCase();
  for (const loc of BANGLADESH_LOCATIONS) {
    if (lower.includes(loc)) {
      return loc === "chittagong" ? "chattogram" : loc;
    }
  }
  return null;
}

function singularize(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

function extractSearchTokens(message: string): string[] {
  const locationSet = new Set(BANGLADESH_LOCATIONS);
  const stopWords = new Set([
    "the",
    "and",
    "for",
    "with",
    "from",
    "that",
    "this",
    "have",
    "what",
    "show",
    "find",
    "want",
    "need",
    "looking",
    "about",
    "under",
    "over",
    "below",
    "above",
    "within",
    "price",
    "budget",
    "item",
    "items",
    "bodlo",
    "please",
    "can",
    "you",
    "are",
    "any",
    "bdt",
    "taka",
    "give",
    "tell",
    "more",
    "which",
    "one",
    "best",
    "value",
    "cheapest",
    "compare",
    "fair",
    "deal",
    "whether",
  ]);

  const rawTokens = message
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(
      (token) =>
        token.length >= 3 &&
        !stopWords.has(token) &&
        !locationSet.has(token) &&
        !/^\d+k?$/.test(token)
    );

  const expanded = new Set<string>();
  for (const token of rawTokens) {
    expanded.add(token);
    expanded.add(singularize(token));
  }

  return Array.from(expanded).slice(0, 10);
}

function buildContextQueryText(message: string, history: HistoryTurn[]): string {
  if (!FOLLOW_UP_PATTERN.test(message)) {
    return message;
  }
  const prevUserTurns = history
    .filter((turn) => turn.role === "user")
    .map((turn) => (turn.text ?? turn.content ?? "").trim())
    .filter(Boolean);
  const lastUser = prevUserTurns[prevUserTurns.length - 1];
  return lastUser ? `${lastUser} ${message}` : message;
}

async function fetchGroundedMarketplaceContext(
  userMessage: string,
  history: HistoryTurn[]
): Promise<{
  categories: Array<{ id: string; name: string; slug: string; description: string }>;
  listings: GroundedListing[];
  strictMatches: GroundedListing[];
  budgetMax: number | null;
  locationHint: string | null;
}> {
  const effectiveQuery = buildContextQueryText(userMessage, history);
  const budgetMax = extractBudgetMax(effectiveQuery);
  const locationHint = extractLocationHint(effectiveQuery);
  const tokens = extractSearchTokens(effectiveQuery);
  const lowerQuery = effectiveQuery.toLowerCase();

  const [rawCategories, allApprovedRaw] = await Promise.all([
    Category.find({ isActive: true })
      .select("_id name slug description")
      .sort({ name: 1 })
      .lean(),
    Listing.find({ status: { $in: ["approved", "active"] } })
      .select(
        "_id title description price condition location images categoryId categorySlug isFeatured views"
      )
      .populate("categoryId", "name slug")
      .sort({ isFeatured: -1, createdAt: -1 })
      .limit(60)
      .lean(),
  ]);

  const matchedCategoryIds = new Set(
    rawCategories
      .filter(
        (c) =>
          lowerQuery.includes(c.name.toLowerCase()) ||
          (c.slug && lowerQuery.includes(c.slug.replace(/-/g, " ")))
      )
      .map((c) => c._id.toString())
  );

  const mapListing = (doc: (typeof allApprovedRaw)[number]): GroundedListing => {
    const cat = doc.categoryId as unknown as {
      _id?: { toString(): string };
      name?: string;
      slug?: string;
    } | null;
    const id = doc._id.toString();
    return {
      _id: id,
      id,
      title: doc.title,
      description: doc.description.slice(0, 240),
      price: doc.price,
      condition: doc.condition,
      location: doc.location,
      category: cat?.name ?? "General",
      categorySlug: doc.categorySlug ?? cat?.slug ?? "",
      image: doc.images?.[0] ?? "",
      isFeatured: Boolean(doc.isFeatured),
      views: doc.views ?? 0,
    };
  };

  // Weighted relevance scoring: product/category matches ALWAYS outrank location-only matches
  const scored = allApprovedRaw.map((doc) => {
    const mapped = mapListing(doc);
    const titleLower = mapped.title.toLowerCase();
    const descLower = mapped.description.toLowerCase();
    const catLower = `${mapped.category} ${mapped.categorySlug}`.toLowerCase();
    const locLower = mapped.location.toLowerCase();

    const catDocId =
      typeof doc.categoryId === "object" && doc.categoryId && "_id" in doc.categoryId
        ? String((doc.categoryId as { _id: { toString(): string } })._id)
        : String(doc.categoryId ?? "");

    let productScore = 0;
    let totalScore = 0;

    if (matchedCategoryIds.has(catDocId)) {
      productScore += 30;
    }

    for (const token of tokens) {
      if (titleLower.includes(token)) {
        productScore += 40;
      } else if (catLower.includes(token)) {
        productScore += 25;
      } else if (descLower.includes(token)) {
        productScore += 18;
      }
    }

    totalScore += productScore;

    if (budgetMax !== null) {
      if (mapped.price <= budgetMax) {
        totalScore += 15;
      } else {
        totalScore -= 25;
      }
    }

    if (locationHint && locLower.includes(locationHint)) {
      totalScore += 10;
    }

    if (mapped.isFeatured) {
      totalScore += 3;
    }

    return { item: mapped, productScore, totalScore };
  });

  const hasProductConstraint = tokens.length > 0 || matchedCategoryIds.size > 0;
  const strictMatches = scored
    .filter((entry) => {
      if (hasProductConstraint) {
        return entry.productScore > 0;
      }
      if (budgetMax !== null && entry.item.price > budgetMax) return false;
      if (locationHint && !entry.item.location.toLowerCase().includes(locationHint)) {
        return false;
      }
      return budgetMax !== null || locationHint !== null;
    })
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      return a.item.price - b.item.price;
    })
    .map((entry) => entry.item)
    .slice(0, 6);

  const rankedAll = scored
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      return b.item.views - a.item.views;
    })
    .map((entry) => entry.item);

  const mergedMap = new Map<string, GroundedListing>();
  for (const item of strictMatches) mergedMap.set(item.id, item);
  for (const item of rankedAll) {
    if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
    if (mergedMap.size >= 14) break;
  }

  return {
    categories: rawCategories.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      slug: c.slug ?? "",
      description: c.description ?? "",
    })),
    listings: Array.from(mergedMap.values()),
    strictMatches,
    budgetMax,
    locationHint,
  };
}

function buildContextualFollowUps(
  greeting: boolean,
  strictMatches: GroundedListing[]
): string[] {
  if (greeting) return GREETING_FOLLOW_UPS;
  if (strictMatches.length >= 2) {
    return [
      "Which one is the best value?",
      "Show cheaper alternatives",
      "How does SSLCommerz work?",
    ];
  }
  if (strictMatches.length === 1) {
    return [
      `Is ${strictMatches[0].title} a fair deal?`,
      "Show similar items on Bodlo",
      "How does SSLCommerz work?",
    ];
  }
  return DEFAULT_FOLLOW_UPS;
}

function buildSystemInstruction(
  categories: Array<{ name: string; slug: string; description: string }>,
  listings: GroundedListing[]
): string {
  const catalogJson = JSON.stringify(
    listings.map((l) => ({
      _id: l._id,
      title: l.title,
      priceBDT: l.price,
      condition: l.condition,
      location: l.location,
      category: l.category,
      categorySlug: l.categorySlug,
      summary: l.description,
    }))
  );

  return [
    "You are Bodlo AI, a helpful, concise shopping assistant for Bodlo — a Bangladeshi community marketplace for verified pre-owned goods.",
    "",
    "STRICT GROUNDING RULES:",
    "1. Format ALL prices in Bangladeshi Taka (৳), e.g., ৳48,000.",
    "2. Use **bold** for product names/prices and concise bullet lists when comparing multiple items.",
    "3. ONLY recommend listings from LIVE_APPROVED_LISTINGS below. NEVER invent, guess, or hallucinate items, prices, or availability.",
    "4. Prioritize matching product/category over location. Never recommend unrelated products just because they are in the same area.",
    "5. Only include exact `_id` values from LIVE_APPROVED_LISTINGS in `recommendedListingIds` (max 5).",
    "6. Use conversation history to accurately answer follow-up questions like \"Which one is cheapest?\" or \"Compare the first two\".",
    "7. For simple greetings (\"hey\", \"hi\", \"hello\", \"salam\") or general FAQ questions where the user is not asking to shop, reply naturally and return an EMPTY `recommendedListingIds: []` array.",
    "8. Always include 2-3 short, actionable `followUps` tailored to the user's message.",
    "",
    "BODLO FAQ:",
    "- Payments: Server-verified SSLCommerz Sandbox checkout in BDT (bKash, Nagad, cards) with downloadable receipts.",
    "- Sellers: Apply with NID/business info; admins review and approve before sellers can list items.",
    "- Reviews: Only buyers with paid and delivered orders can leave a verified 1-5 star review.",
    "- Chat: Real-time buyer-seller messaging powered by Pusher.",
    "",
    `CATEGORIES: ${JSON.stringify(categories.map((c) => c.name))}`,
    `LIVE_APPROVED_LISTINGS: ${catalogJson}`,
    "",
    "Return JSON strictly with: `reply` (string), `recommendedListingIds` (string[]), `followUps` (string[] of 2-3 short follow-ups).",
  ].join("\n");
}

export const chatWithBodloAssistant = catchAsync(
  async (req: Request, res: Response) => {
    const { message, history = [] } = req.body as {
      message: string;
      history: HistoryTurn[];
    };

    const recentHistory = history.slice(-8);
    const greeting = isSimpleGreeting(message);

    const { categories, listings, strictMatches } =
      await fetchGroundedMarketplaceContext(message, recentHistory);

    const listingById = new Map(listings.map((item) => [item.id, item]));
    const fallbackRecommendations = greeting ? [] : strictMatches.slice(0, 5);
    const defaultFollowUps = buildContextualFollowUps(greeting, strictMatches);
    const ai = getGenAI();

    if (!ai) {
      console.error("[AI] GEMINI_API_KEY is missing in bodlo-server/.env");
      const offlineReply = greeting
        ? "Hey! I'm Bodlo Assistant. Tell me what you're looking for (category, budget in ৳, or location) or ask how buying, selling, and SSLCommerz checkout work on Bodlo."
        : fallbackRecommendations.length > 0
          ? `Bodlo AI is temporarily offline, but I found **${fallbackRecommendations.length} matching listing(s)** in Bangladeshi Taka (৳).`
          : "Bodlo AI is temporarily unavailable because `GEMINI_API_KEY` is not configured on the server.";

      res.status(503).json({
        success: false,
        message: "Bodlo AI service is currently unavailable",
        reply: offlineReply,
        listings: fallbackRecommendations,
        recommendedListings: fallbackRecommendations,
        followUps: defaultFollowUps,
        suggestedPrompts: defaultFollowUps,
        degraded: true,
        ...(env.nodeEnv !== "production"
          ? { debugError: "GEMINI_API_KEY is missing in bodlo-server/.env" }
          : {}),
        data: {
          reply: offlineReply,
          listings: fallbackRecommendations,
          recommendedListings: fallbackRecommendations,
          followUps: defaultFollowUps,
          suggestedPrompts: defaultFollowUps,
          degraded: true,
        },
      });
      return;
    }

    const systemInstruction = buildSystemInstruction(categories, listings);
    const contents = buildGeminiContents(recentHistory, message);

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        reply: { type: Type.STRING },
        recommendedListingIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        followUps: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ["reply", "recommendedListingIds", "followUps"],
    };

    try {
      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
        null;
      let usedModel = "";
      let lastError: unknown = null;

      for (const modelName of getModelsToTry()) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            response = await ai.models.generateContent({
              model: modelName,
              contents,
              config: {
                systemInstruction,
                responseMimeType: "application/json",
                responseSchema,
              },
            });
            usedModel = modelName;
            lastError = null;
            break;
          } catch (err) {
            lastError = err;
            const meta = getErrorMeta(err);
            console.error("[AI] Gemini call failed:", {
              model: modelName,
              attempt: attempt + 1,
              status: meta.status,
              message: meta.message,
            });
            // Retry once on transient 503 high-demand spikes before moving to fallback model
            if (meta.status === 503 && attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 450));
              continue;
            }
            break;
          }
        }
        if (response) break;
      }

      if (!response) {
        throw lastError ?? new Error("All Gemini models failed to respond");
      }

      const rawText = response.text?.trim() ?? "";
      const parsed = parseAssistantJson(rawText, defaultFollowUps);

      const recommendedListings = greeting
        ? []
        : Array.from(new Set(parsed.recommendedListingIds ?? []))
            .map((id) => listingById.get(id))
            .filter((item): item is GroundedListing => Boolean(item))
            .slice(0, 5);

      const finalFollowUps =
        parsed.followUps && parsed.followUps.length > 0
          ? parsed.followUps
          : defaultFollowUps;

      res.status(200).json({
        success: true,
        message: "Bodlo AI responded successfully",
        reply: parsed.reply,
        listings: recommendedListings,
        recommendedListings,
        followUps: finalFollowUps,
        suggestedPrompts: finalFollowUps,
        degraded: false,
        model: usedModel,
        data: {
          reply: parsed.reply,
          listings: recommendedListings,
          recommendedListings,
          followUps: finalFollowUps,
          suggestedPrompts: finalFollowUps,
          degraded: false,
          model: usedModel,
          groundedCatalogCount: listings.length,
        },
      });
    } catch (error) {
      const meta = getErrorMeta(error);
      console.error("[AI] Gemini call failed:", {
        model: "all-models-failed",
        status: meta.status,
        message: meta.message,
      });

      const errorReply = greeting
        ? "Hey! I'm having a quick hiccup reaching Gemini right now. Please try again in a moment, or browse listings directly on Bodlo."
        : fallbackRecommendations.length > 0
          ? `I'm having trouble reaching Gemini right now, so here are **${fallbackRecommendations.length} matching live Bodlo listing(s)** based on your query.`
          : "Sorry, Bodlo AI is temporarily unavailable. Check the server terminal logs for the Gemini error details.";

      res.status(503).json({
        success: false,
        message: "Bodlo AI encountered a temporary service error",
        reply: errorReply,
        listings: fallbackRecommendations,
        recommendedListings: fallbackRecommendations,
        followUps: defaultFollowUps,
        suggestedPrompts: defaultFollowUps,
        degraded: true,
        ...(env.nodeEnv !== "production" ? { debugError: meta.message } : {}),
        data: {
          reply: errorReply,
          listings: fallbackRecommendations,
          recommendedListings: fallbackRecommendations,
          followUps: defaultFollowUps,
          suggestedPrompts: defaultFollowUps,
          degraded: true,
          ...(env.nodeEnv !== "production" ? { debugError: meta.message } : {}),
        },
      });
    }
  }
);
