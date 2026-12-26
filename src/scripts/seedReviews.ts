import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { Listing } from "../modules/listings/listing.model.js";
import { Order } from "../modules/orders/order.model.js";
import { Payment } from "../modules/payments/payment.model.js";
import { Review } from "../modules/reviews/review.model.js";
import { User, type IUser } from "../modules/users/user.model.js";

interface SeedBuyerSpec {
  key: "farhana" | "mahmud" | "nafisa";
  name: string;
  email: string;
  location: string;
  address: string;
  profileImage: string;
}

type ExistingBuyerKey = "mehedi" | "sadia";
type BuyerRef = ExistingBuyerKey | SeedBuyerSpec["key"];

interface SeedReviewSpec {
  transactionId: string;
  receiptNumber: string;
  listingId: string;
  buyerKey: BuyerRef;
  shippingAddress: string;
  cardType: "BKASH" | "NAGAD" | "VISA";
  rating: 4 | 5;
  daysAgo: number;
  comment: string;
}

const EXISTING_BUYER_IDS: Record<ExistingBuyerKey, string> = {
  mehedi: "6b2b83e7fe5e24c1e2718313",
  sadia: "6b2b83e7fe5e24c1e2718315",
};

const SEED_BUYERS: SeedBuyerSpec[] = [
  {
    key: "farhana",
    name: "Farhana Chowdhury",
    email: "farhana.buyer@bodlo.app",
    location: "Chattogram",
    address: "GEC Circle, Chattogram",
    profileImage:
      "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=240&q=80",
  },
  {
    key: "mahmud",
    name: "Mahmudul Hasan",
    email: "mahmud.buyer@bodlo.app",
    location: "Banani, Dhaka",
    address: "Road 11, Banani, Dhaka",
    profileImage:
      "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=240&q=80",
  },
  {
    key: "nafisa",
    name: "Nafisa Tabassum",
    email: "nafisa.buyer@bodlo.app",
    location: "Rajshahi",
    address: "Shaheb Bazar, Rajshahi",
    profileImage:
      "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=240&q=80",
  },
];

const SEED_REVIEWS: SeedReviewSpec[] = [
  {
    transactionId: "SEED-TXN-REV-01",
    receiptNumber: "SEED-RCPT-REV-01",
    listingId: "6b2b83e7fe5e24c1e271832d",
    buyerKey: "mehedi",
    shippingAddress: "House 22, Road 9, Sector 7, Uttara, Dhaka",
    cardType: "BKASH",
    rating: 5,
    daysAgo: 2,
    comment:
      "Keys feel crisp and all Bluetooth modes work as described. Seller packed the Keychron K2 neatly and delivered to Uttara right on time.",
  },
  {
    transactionId: "SEED-TXN-REV-02",
    receiptNumber: "SEED-RCPT-REV-02",
    listingId: "6b2b83e7fe5e24c1e2718328",
    buyerKey: "sadia",
    shippingAddress: "Zindabazar Main Road, Sylhet",
    cardType: "NAGAD",
    rating: 5,
    daysAgo: 5,
    comment:
      "Sturdy wooden study desk with only light wear as shown in the photos. Pickup coordination from Dhanmondi to Sylhet went smoothly.",
  },
  {
    transactionId: "SEED-TXN-REV-03",
    receiptNumber: "SEED-RCPT-REV-03",
    listingId: "6b2bf12d20db81b19793cef7",
    buyerKey: "farhana",
    shippingAddress: "Flat 4B, GEC Circle, Chattogram",
    cardType: "BKASH",
    rating: 5,
    daysAgo: 8,
    comment:
      "Clean pages with no torn binding, ideal for my university semester. Easy local handover in Chattogram and clear communication throughout.",
  },
  {
    transactionId: "SEED-TXN-REV-04",
    receiptNumber: "SEED-RCPT-REV-04",
    listingId: "6b2bf12d20db81b19793cf0f",
    buyerKey: "mahmud",
    shippingAddress: "House 18, Road 11, Banani, Dhaka",
    cardType: "VISA",
    rating: 5,
    daysAgo: 12,
    comment:
      "Brand-new Giro helmet with original padding and adjustment dial working smoothly. Fast delivery around Banani and verified receipt right after payment.",
  },
  {
    transactionId: "SEED-TXN-REV-05",
    receiptNumber: "SEED-RCPT-REV-05",
    listingId: "6b2bf12d20db81b19793cf1f",
    buyerKey: "nafisa",
    shippingAddress: "Shaheb Bazar Zero Point, Rajshahi",
    cardType: "NAGAD",
    rating: 5,
    daysAgo: 16,
    comment:
      "Heats up quickly and the steam output works cleanly with zero leaks. Arrived safely in Rajshahi in like-new condition just as listed.",
  },
  {
    transactionId: "SEED-TXN-REV-06",
    receiptNumber: "SEED-RCPT-REV-06",
    listingId: "6b2bf12d20db81b19793cefd",
    buyerKey: "mehedi",
    shippingAddress: "House 22, Road 9, Sector 7, Uttara, Dhaka",
    cardType: "BKASH",
    rating: 4,
    daysAgo: 20,
    comment:
      "Good heavy denim and accurate Size L fit, looked barely worn. Courier from Dhanmondi took an extra day, otherwise very happy with the jacket.",
  },
];

async function resolveBuyerMap(): Promise<Record<BuyerRef, IUser>> {
  const buyers = {} as Partial<Record<BuyerRef, IUser>>;

  for (const [key, id] of Object.entries(EXISTING_BUYER_IDS) as Array<
    [ExistingBuyerKey, string]
  >) {
    const user = await User.findById(id);
    if (!user) {
      throw new Error(`Existing buyer not found for key "${key}" (${id})`);
    }
    if (user.isBanned) {
      throw new Error(`Existing buyer "${user.name}" (${id}) is banned`);
    }
    buyers[key] = user;
  }

  for (const spec of SEED_BUYERS) {
    let user = await User.findOne({ email: spec.email });
    if (!user) {
      user = await User.create({
        name: spec.name,
        email: spec.email,
        emailVerified: true,
        image: spec.profileImage,
        profileImage: spec.profileImage,
        location: spec.location,
        address: spec.address,
        role: "user",
        sellerStatus: "none",
        isVerified: true,
        isBanned: false,
      });
      console.log(`Created buyer account: ${user.name} (${spec.location})`);
    }
    buyers[spec.key] = user;
  }

  return buyers as Record<BuyerRef, IUser>;
}

async function seedReviews(): Promise<void> {
  await connectDB();

  const buyers = await resolveBuyerMap();
  const results: Array<{
    action: "inserted" | "skipped";
    reviewer: string;
    location: string;
    listingTitle: string;
    rating: number;
    transactionId: string;
  }> = [];

  for (const spec of SEED_REVIEWS) {
    const existingPayment = await Payment.findOne({
      transactionId: spec.transactionId,
    }).lean();

    const buyer = buyers[spec.buyerKey];
    const listing = await Listing.findById(spec.listingId).lean();
    if (!listing) {
      throw new Error(`Listing not found for ${spec.transactionId}: ${spec.listingId}`);
    }

    if (String(buyer._id) === String(listing.sellerId)) {
      throw new Error(`Buyer cannot be seller for ${spec.transactionId}`);
    }

    if (existingPayment) {
      results.push({
        action: "skipped",
        reviewer: buyer.name,
        location: buyer.location || "Bangladesh",
        listingTitle: listing.title,
        rating: spec.rating,
        transactionId: spec.transactionId,
      });
      continue;
    }

    const now = Date.now();
    const orderDate = new Date(now - spec.daysAgo * 86_400_000);
    const updatedDate = new Date(
      Math.min(now, orderDate.getTime() + 86_400_000)
    );
    const reviewDate = new Date(
      Math.min(now, orderDate.getTime() + 36 * 3_600_000)
    );

    const order = await Order.create({
      buyerId: buyer._id,
      sellerId: listing.sellerId,
      listingId: listing._id,
      amount: listing.price,
      currency: "BDT",
      status: "delivered",
      paymentStatus: "paid",
      shippingAddress: spec.shippingAddress,
      createdAt: orderDate,
      updatedAt: updatedDate,
    });

    await Payment.create({
      orderId: order._id,
      buyerId: buyer._id,
      sellerId: listing.sellerId,
      transactionId: spec.transactionId,
      receiptNumber: spec.receiptNumber,
      amount: listing.price,
      currency: "BDT",
      method: "sslcommerz",
      provider: "sslcommerz",
      status: "paid",
      cardType: spec.cardType,
      paidAt: orderDate,
      createdAt: orderDate,
    });

    await Review.create({
      orderId: order._id,
      reviewerId: buyer._id,
      sellerId: listing.sellerId,
      listingId: listing._id,
      rating: spec.rating,
      comment: spec.comment,
      createdAt: reviewDate,
    });

    results.push({
      action: "inserted",
      reviewer: buyer.name,
      location: buyer.location || "Bangladesh",
      listingTitle: listing.title,
      rating: spec.rating,
      transactionId: spec.transactionId,
    });
  }

  const totalReviews = await Review.countDocuments();
  console.log("SEED_RESULTS:", JSON.stringify(results, null, 2));
  console.log("TOTAL_REVIEWS_IN_DB:", totalReviews);
}

seedReviews()
  .catch((error) => {
    console.error("[seedReviews] Failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
