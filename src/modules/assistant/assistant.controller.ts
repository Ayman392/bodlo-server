import { GoogleGenAI, Type } from "@google/genai";
import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { escapeRegex } from "../../utils/regex.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { Category } from "../categories/category.model.js";
import { Listing } from "../listings/listing.model.js";

interface GroundedListing {
  id: string;
  title: string;
  description: string;
  price: number;
  condition: string;
  location: string;
  category: string;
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
  "Show me affordable electronics under $300",
  "How do I become an approved seller on Bodlo?",
  "How do payments and buyer protection work?",
];

let genAiClient: GoogleGenAI | null = null;

function getGenAI(): GoogleGenAI | null {
  if (!env.gemini.apiKey) return null;
  if (!genAiClient) {
    genAiClient = new GoogleGenAI({ apiKey: env.gemini.apiKey });
  }
  return genAiClient;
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
    "price",
    "item",
    "items",
    "bodlo",
    "please",
    "can",
    "you",
    "are",
    "any",
  ]);

  return message
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !stopWords.has(token))
    .slice(0, 6);
}

async function fetchGroundedMarketplaceContext(userMessage: string): Promise<{
  categories: Array<{ id: string; name: string; description: string }>;
  listings: GroundedListing[];
  keywordMatches: GroundedListing[];
}> {
  const [rawCategories, recentApproved] = await Promise.all([
    Category.find({ isActive: true })
      .select("_id name description")
      .sort({ name: 1 })
      .lean(),
    Listing.find({ status: { $in: ["approved", "active"] } })
      .select(
        "_id title description price condition location images categoryId isFeatured views"
      )
      .populate("categoryId", "name")
      .sort({ isFeatured: -1, views: -1, createdAt: -1 })
      .limit(35)
      .lean(),
  ]);

  const tokens = extractSearchTokens(userMessage);
  let keywordRaw: typeof recentApproved = [];

  if (tokens.length > 0) {
    const orClauses = tokens.flatMap((token) => {
      const regex = new RegExp(escapeRegex(token), "i");
      return [{ title: regex }, { description: regex }, { location: regex }];
    });

    keywordRaw = await Listing.find({
      status: { $in: ["approved", "active"] },
      $or: orClauses,
    })
      .select(
        "_id title description price condition location images categoryId isFeatured views"
      )
      .populate("categoryId", "name")
      .sort({ isFeatured: -1, price: 1 })
      .limit(15)
      .lean();
  }

  const mapListing = (doc: (typeof recentApproved)[number]): GroundedListing => {
    const cat = doc.categoryId as unknown as { name?: string } | null;
    return {
      id: doc._id.toString(),
      title: doc.title,
      description: doc.description.slice(0, 260),
      price: doc.price,
      condition: doc.condition,
      location: doc.location,
      category: cat?.name ?? "General",
      image: doc.images?.[0] ?? "",
      isFeatured: Boolean(doc.isFeatured),
      views: doc.views ?? 0,
    };
  };

  const mergedMap = new Map<string, GroundedListing>();
  const keywordMatches = keywordRaw.map(mapListing);

  for (const item of keywordMatches) {
    mergedMap.set(item.id, item);
  }
  for (const raw of recentApproved) {
    const item = mapListing(raw);
    if (!mergedMap.has(item.id)) {
      mergedMap.set(item.id, item);
    }
  }

  const categories = rawCategories.map((c) => ({
    id: c._id.toString(),
    name: c.name,
    description: c.description ?? "",
  }));

  return {
    categories,
    listings: Array.from(mergedMap.values()).slice(0, 40),
    keywordMatches: keywordMatches.slice(0, 5),
  };
}

function buildSystemInstruction(
  categories: Array<{ id: string; name: string; description: string }>,
  listings: GroundedListing[]
): string {
  const catalogJson = JSON.stringify(
    listings.map((l) => ({
      id: l.id,
      title: l.title,
      price: l.price,
      condition: l.condition,
      location: l.location,
      category: l.category,
      isFeatured: l.isFeatured,
      summary: l.description,
    }))
  );

  const categoriesJson = JSON.stringify(
    categories.map((c) => ({ name: c.name, description: c.description }))
  );

  return [
    "You are Bodlo Assistant, the helpful, concise AI shopping assistant for Bodlo — a community buy-and-sell marketplace for pre-owned goods.",
    "",
    "STRICT GROUNDING RULES:",
    "1. You MUST ONLY recommend listings that exist in the LIVE_APPROVED_LISTINGS catalog below.",
    "2. ALWAYS cite exact listing titles, exact prices (in USD), exact locations, and exact listing IDs from LIVE_APPROVED_LISTINGS.",
    "3. NEVER invent, guess, or fabricate any listing, price, discount, seller contact info, or stock availability.",
    "4. If no listing in LIVE_APPROVED_LISTINGS matches the user's request, state honestly that no exact match is currently available on Bodlo and optionally suggest the closest available items or categories.",
    "5. Only include IDs from LIVE_APPROVED_LISTINGS in `recommendedListingIds` (at most 5 IDs).",
    "",
    "BODLO MARKETPLACE FAQ KNOWLEDGE:",
    "- Buying: Browse/filter approved listings, add items to your Wishlist (you automatically receive email & in-app price-drop alerts when a seller lowers the price), place an order with your shipping address, pay securely via Stripe Checkout, and confirm delivery once received.",
    "- Selling: Submit a 'Become a Seller' application with your business name, description, and NID/verification document. Once an admin approves your seller account, you can publish listings (new listings start as pending until admin approval) and mark paid orders as shipped.",
    "- Payments & Safety: All payments are processed and verified server-side with Stripe Checkout. Once verified, the order is confirmed, the item is marked sold, and both buyer and seller receive confirmation emails. Cancellations and refunds are handled by Bodlo admins.",
    "- Reviews: Verified buyers can submit a 1-to-5 star review only after their order status is marked 'delivered' (one review per order).",
    "- Messaging: Buyers and sellers can message each other in real time directly from any listing page.",
    "",
    `ACTIVE_CATEGORIES: ${categoriesJson}`,
    `LIVE_APPROVED_LISTINGS: ${catalogJson}`,
    "",
    "Respond strictly as JSON with keys: `reply` (friendly markdown/plain-text response), `recommendedListingIds` (array of exact listing ID strings from LIVE_APPROVED_LISTINGS), and `suggestedPrompts` (2-3 short follow-up questions).",
  ].join("\n");
}

export const chatWithBodloAssistant = catchAsync(
  async (req: Request, res: Response) => {
    const { message, history } = req.body as {
      message: string;
      history: Array<{ role: "user" | "assistant" | "model"; content: string }>;
    };

    const { categories, listings, keywordMatches } =
      await fetchGroundedMarketplaceContext(message);

    const listingById = new Map(listings.map((item) => [item.id, item]));
    const ai = getGenAI();

    if (!ai) {
      sendResponse(res, 503, {
        success: false,
        message: "Bodlo Assistant AI service is currently unavailable",
        data: {
          reply:
            keywordMatches.length > 0
              ? `Our AI assistant is temporarily offline, but I found ${keywordMatches.length} live listing(s) on Bodlo matching your message.`
              : "Bodlo Assistant is temporarily unavailable because the AI service is not configured. You can still browse and filter live listings directly on the marketplace.",
          recommendedListings: keywordMatches,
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
        parts: [{ text: turn.content }],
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
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents,
        config: {
          systemInstruction,
          temperature: 0.3,
          responseMimeType: "application/json",
          responseSchema,
        },
      });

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

      // Strictly ground recommended listings against verified live DB documents
      const recommendedListings = Array.from(
        new Set(parsed.recommendedListingIds ?? [])
      )
        .map((id) => listingById.get(id))
        .filter((item): item is GroundedListing => Boolean(item))
        .slice(0, 5);

      sendResponse(res, 200, {
        message: "Bodlo Assistant responded successfully",
        data: {
          reply: parsed.reply,
          recommendedListings,
          suggestedPrompts:
            parsed.suggestedPrompts && parsed.suggestedPrompts.length > 0
              ? parsed.suggestedPrompts
              : DEFAULT_SUGGESTED_PROMPTS,
          groundedCatalogCount: listings.length,
        },
      });
    } catch (error) {
      console.error("[Bodlo Assistant] Gemini API error:", error);

      sendResponse(res, 503, {
        success: false,
        message: "Bodlo Assistant encountered a temporary AI service error",
        data: {
          reply:
            keywordMatches.length > 0
              ? `I'm having trouble reaching our AI service right now, but here are ${keywordMatches.length} live Bodlo listing(s) that match your search.`
              : "Sorry, Bodlo Assistant is temporarily busy right now. Please try again in a moment or use the marketplace search filters.",
          recommendedListings: keywordMatches,
          suggestedPrompts: DEFAULT_SUGGESTED_PROMPTS,
          degraded: true,
        },
      });
    }
  }
);
