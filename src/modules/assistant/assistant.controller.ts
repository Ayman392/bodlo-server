import { GoogleGenAI, Type } from "@google/genai";
import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { escapeRegex } from "../../utils/regex.js";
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
  suggestedPrompts?: string[];
}

const DEFAULT_SUGGESTED_PROMPTS = [
  "Show me laptops under ৳60,000 in Dhaka",
  "How do I become an approved seller on Bodlo?",
  "How do SSLCommerz payments and reviews work?",
];

const BANGLADESH_LOCATIONS = [
  "mirpur",
  "dhanmondi",
  "uttara",
  "banani",
  "gulshan",
  "chattogram",
  "chittagong",
  "sylhet",
  "rajshahi",
  "khulna",
  "dhaka",
];

const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"] as const;

const SIMPLE_GREETING_PATTERN =
  /^(?:hi|hey|hello|heya|yo|hola|salam|assalam(?:u|o)?\s*alaikum|good\s*(?:morning|afternoon|evening)|how\s+are\s+you|thanks|thank\s+you|ok|okay|sup)[\s!.,?]*$/i;

function isSimpleGreeting(message: string): boolean {
  const trimmed = message.trim();
  return trimmed.length <= 40 && SIMPLE_GREETING_PATTERN.test(trimmed);
}

let genAiClient: GoogleGenAI | null = null;

function getGenAI(): GoogleGenAI | null {
  if (!env.gemini.apiKey) return null;
  if (!genAiClient) {
    genAiClient = new GoogleGenAI({ apiKey: env.gemini.apiKey });
  }
  return genAiClient;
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

function extractSearchTokens(message: string): string[] {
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
  ]);

  return message
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !stopWords.has(token) && !/^\d+k?$/.test(token))
    .slice(0, 6);
}

async function fetchGroundedMarketplaceContext(userMessage: string): Promise<{
  categories: Array<{ id: string; name: string; slug: string; description: string }>;
  listings: GroundedListing[];
  strictMatches: GroundedListing[];
  budgetMax: number | null;
  locationHint: string | null;
}> {
  const budgetMax = extractBudgetMax(userMessage);
  const locationHint = extractLocationHint(userMessage);
  const tokens = extractSearchTokens(userMessage);

  const [rawCategories, fallbackRaw] = await Promise.all([
    Category.find({ isActive: true })
      .select("_id name slug description")
      .sort({ name: 1 })
      .lean(),
    Listing.find({ status: { $in: ["approved", "active"] } })
      .select(
        "_id title description price condition location images categoryId categorySlug isFeatured views"
      )
      .populate("categoryId", "name slug")
      .sort({ createdAt: -1 })
      .limit(8)
      .lean(),
  ]);

  const matchedCategorySlugs = rawCategories
    .filter((c) => {
      const lowerMsg = userMessage.toLowerCase();
      return (
        lowerMsg.includes(c.name.toLowerCase()) ||
        (c.slug && lowerMsg.includes(c.slug.replace(/-/g, " ")))
      );
    })
    .map((c) => c._id);

  const strictFilter: Record<string, unknown> = {
    status: { $in: ["approved", "active"] },
  };
  const andConditions: Array<Record<string, unknown>> = [];

  if (budgetMax !== null) {
    andConditions.push({ price: { $lte: budgetMax } });
  }
  if (locationHint) {
    andConditions.push({ location: new RegExp(escapeRegex(locationHint), "i") });
  }
  if (matchedCategorySlugs.length > 0) {
    andConditions.push({ categoryId: { $in: matchedCategorySlugs } });
  } else if (tokens.length > 0) {
    const orClauses = tokens.flatMap((token) => {
      const regex = new RegExp(escapeRegex(token), "i");
      return [{ title: regex }, { description: regex }, { location: regex }];
    });
    andConditions.push({ $or: orClauses });
  }

  let strictRaw: typeof fallbackRaw = [];
  if (andConditions.length > 0) {
    strictFilter.$and = andConditions;
    strictRaw = await Listing.find(strictFilter)
      .select(
        "_id title description price condition location images categoryId categorySlug isFeatured views"
      )
      .populate("categoryId", "name slug")
      .sort({ isFeatured: -1, price: 1 })
      .limit(10)
      .lean();
  }

  const mapListing = (doc: (typeof fallbackRaw)[number]): GroundedListing => {
    const cat = doc.categoryId as unknown as { name?: string; slug?: string } | null;
    const id = doc._id.toString();
    return {
      _id: id,
      id,
      title: doc.title,
      description: doc.description.slice(0, 220),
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

  const strictMatches = strictRaw.map(mapListing);
  const poolSource = strictMatches.length > 0 ? strictMatches : fallbackRaw.map(mapListing);

  const mergedMap = new Map<string, GroundedListing>();
  for (const item of poolSource) mergedMap.set(item.id, item);
  for (const item of fallbackRaw.map(mapListing)) {
    if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
  }

  return {
    categories: rawCategories.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      slug: c.slug ?? "",
      description: c.description ?? "",
    })),
    listings: Array.from(mergedMap.values()).slice(0, 12),
    strictMatches: strictMatches.slice(0, 5),
    budgetMax,
    locationHint,
  };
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
    "2. ONLY recommend listings from LIVE_APPROVED_LISTINGS below. NEVER invent, guess, or hallucinate items, prices, or availability.",
    "3. Briefly explain why each recommended item fits the buyer's budget, location, or needs.",
    "4. Only include exact `_id` values from LIVE_APPROVED_LISTINGS in `recommendedListingIds` (max 5).",
    "5. If no listing strictly matches, honestly say so and suggest the closest alternatives from LIVE_APPROVED_LISTINGS.",
    "6. For simple greetings (e.g., \"hey\", \"hi\", \"hello\", \"salam\") or general FAQ questions where the user is not asking to browse or find products, reply naturally and concisely and return an EMPTY `recommendedListingIds: []` array.",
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
    "Return JSON strictly with: `reply` (string), `recommendedListingIds` (string[]), `suggestedPrompts` (string[] of 2-3 short follow-ups).",
  ].join("\n");
}

export const chatWithBodloAssistant = catchAsync(
  async (req: Request, res: Response) => {
    const { message, history } = req.body as {
      message: string;
      history: Array<{
        role: "user" | "assistant" | "model";
        content?: string;
        text?: string;
      }>;
    };

    const greeting = isSimpleGreeting(message);
    const { categories, listings, strictMatches } =
      await fetchGroundedMarketplaceContext(message);

    const listingById = new Map(listings.map((item) => [item.id, item]));
    const fallbackRecommendations = greeting ? [] : strictMatches.slice(0, 5);
    const ai = getGenAI();

    if (!ai) {
      console.error("Gemini error: GEMINI_API_KEY is not configured in .env");
      const offlineReply = greeting
        ? "Hey! I'm Bodlo Assistant. Tell me what you're looking for (category, budget in ৳, or location) or ask how buying, selling, and SSLCommerz checkout work on Bodlo."
        : fallbackRecommendations.length > 0
          ? `Bodlo AI is temporarily offline, but here are ${fallbackRecommendations.length} matching live listing(s) on Bodlo in Bangladeshi Taka (৳).`
          : "Bodlo AI is temporarily unavailable because GEMINI_API_KEY is not configured.";

      res.status(503).json({
        success: false,
        message: "Bodlo AI service is currently unavailable",
        reply: offlineReply,
        recommendedListings: fallbackRecommendations,
        data: {
          reply: offlineReply,
          recommendedListings: fallbackRecommendations,
          suggestedPrompts: DEFAULT_SUGGESTED_PROMPTS,
          degraded: true,
        },
      });
      return;
    }

    const systemInstruction = buildSystemInstruction(categories, listings);
    const contents = [
      ...history.map((turn) => ({
        role: turn.role === "user" ? "user" : "model",
        parts: [{ text: turn.text ?? turn.content ?? "" }],
      })),
      {
        role: "user",
        parts: [{ text: message }],
      },
    ];

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        reply: { type: Type.STRING },
        recommendedListingIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        suggestedPrompts: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ["reply", "recommendedListingIds", "suggestedPrompts"],
    };

    try {
      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
        null;
      let lastError: unknown = null;

      for (const modelName of GEMINI_MODELS) {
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
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          console.error(`Gemini error (${modelName}):`, err);
        }
      }

      if (!response) {
        throw lastError ?? new Error("All Gemini models failed to respond");
      }

      const rawText = response.text?.trim() ?? "";
      let parsed: AssistantModelOutput = {
        reply:
          "I couldn't generate a response right now. Please try rephrasing your question.",
        recommendedListingIds: [],
        suggestedPrompts: DEFAULT_SUGGESTED_PROMPTS,
      };

      if (rawText) {
        try {
          const candidate = JSON.parse(rawText) as Partial<AssistantModelOutput>;
          parsed = {
            reply:
              typeof candidate.reply === "string" && candidate.reply.trim()
                ? candidate.reply.trim()
                : rawText,
            recommendedListingIds: Array.isArray(candidate.recommendedListingIds)
              ? candidate.recommendedListingIds.filter(
                (id): id is string => typeof id === "string"
              )
              : [],
            suggestedPrompts: Array.isArray(candidate.suggestedPrompts)
              ? candidate.suggestedPrompts
                .filter((p): p is string => typeof p === "string")
                .slice(0, 3)
              : DEFAULT_SUGGESTED_PROMPTS,
          };
        } catch {
          parsed.reply = rawText;
        }
      }

      const recommendedListings = greeting
        ? []
        : Array.from(new Set(parsed.recommendedListingIds ?? []))
            .map((id) => listingById.get(id))
            .filter((item): item is GroundedListing => Boolean(item))
            .slice(0, 5);

      const finalPrompts =
        parsed.suggestedPrompts && parsed.suggestedPrompts.length > 0
          ? parsed.suggestedPrompts
          : DEFAULT_SUGGESTED_PROMPTS;

      res.status(200).json({
        success: true,
        message: "Bodlo AI responded successfully",
        reply: parsed.reply,
        recommendedListings,
        data: {
          reply: parsed.reply,
          recommendedListings,
          suggestedPrompts: finalPrompts,
          groundedCatalogCount: listings.length,
        },
      });
    } catch (error) {
      console.error("Gemini error:", error);

      const errorReply = greeting
        ? "Hey! I'm having a quick hiccup reaching Gemini right now. Please try again in a moment, or browse listings directly on Bodlo."
        : fallbackRecommendations.length > 0
          ? `I'm having trouble reaching Gemini right now, but here are ${fallbackRecommendations.length} matching live Bodlo listing(s).`
          : "Sorry, Bodlo AI is temporarily busy. Please try again in a moment.";

      res.status(503).json({
        success: false,
        message: "Bodlo AI encountered a temporary service error",
        reply: errorReply,
        recommendedListings: fallbackRecommendations,
        data: {
          reply: errorReply,
          recommendedListings: fallbackRecommendations,
          suggestedPrompts: DEFAULT_SUGGESTED_PROMPTS,
          degraded: true,
        },
      });
    }
  }
);
