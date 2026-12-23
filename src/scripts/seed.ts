import { hashPassword } from "better-auth/crypto";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { env } from "../config/env.js";
import { Category } from "../modules/categories/category.model.js";
import { Listing, type ListingCondition, type ListingStatus } from "../modules/listings/listing.model.js";
import { Message } from "../modules/messages/message.model.js";
import { Notification } from "../modules/notifications/notification.model.js";
import { Order } from "../modules/orders/order.model.js";
import { Payment } from "../modules/payments/payment.model.js";
import { Review } from "../modules/reviews/review.model.js";
import { SellerApplication } from "../modules/sellerApplications/sellerApplication.model.js";
import { User } from "../modules/users/user.model.js";

interface SeedListingInput {
  title: string;
  description: string;
  price: number;
  categoryName: string;
  condition: ListingCondition;
  location: string;
  seller: "seller1" | "seller2";
  status: ListingStatus;
  isFeatured?: boolean;
  isNegotiable: boolean;
  specifications: Record<string, string>;
  views: number;
  images: string[];
}

async function seed() {
  if (env.nodeEnv === "production" && !process.argv.includes("--force")) {
    throw new Error(
      "Refusing to run destructive seed script in production without --force."
    );
  }

  console.log("Connecting to MongoDB...");
  await connectDB();

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("MongoDB native database handle is not available.");
  }

  console.log("Clearing existing development marketplace & auth collections...");
  await Promise.all([
    Notification.deleteMany({}),
    Message.deleteMany({}),
    Review.deleteMany({}),
    Payment.deleteMany({}),
    Order.deleteMany({}),
    SellerApplication.deleteMany({}),
    Listing.deleteMany({}),
    Category.deleteMany({}),
    User.deleteMany({}),
    db.collection("accounts").deleteMany({}),
    db.collection("sessions").deleteMany({}),
    db.collection("verifications").deleteMany({}),
  ]);

  // 1. Seed Users (1 admin, 2 approved sellers, 1 pending seller, 2 buyers)
  // Passwords are stored in BetterAuth's `accounts` collection, not on `users`.
  const devPassword = process.env.SEED_DEFAULT_PASSWORD || "Password123!";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || devPassword;

  const [admin, seller1, seller2, pendingSeller, buyer1, buyer2] =
    await User.insertMany([
      {
        name: "Ayman Rahman",
        email: "admin@bodlo.app",
        profileImage:
          "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=240&q=80",
        phone: "01711-000001",
        address: "Gulshan 2, Dhaka 1212",
        location: "Gulshan 2, Dhaka",
        role: "admin",
        sellerStatus: "none",
        isVerified: true,
        isBanned: false,
      },
      {
        name: "Rafiq Hasan",
        email: "rafiq.seller@bodlo.app",
        profileImage:
          "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=240&q=80",
        phone: "01712-345678",
        address: "Mirpur 10, Dhaka 1216",
        location: "Mirpur, Dhaka",
        role: "seller",
        sellerStatus: "approved",
        businessName: "Dhaka Tech Vault",
        businessDescription:
          "Verified pre-owned laptops, phones, smartwatches, and audio gear inspected in Mirpur.",
        isVerified: true,
        isBanned: false,
      },
      {
        name: "Nusrat Jahan",
        email: "nusrat.seller@bodlo.app",
        profileImage:
          "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&q=80",
        phone: "01819-445566",
        address: "Dhanmondi 27, Dhaka 1209",
        location: "Dhanmondi, Dhaka",
        role: "seller",
        sellerStatus: "approved",
        businessName: "Nusrat Pre-Loved Hub",
        businessDescription:
          "Curated furniture, academic books, home appliances, and commuter gear from Dhaka homes.",
        isVerified: true,
        isBanned: false,
      },
      {
        name: "Mehedi Karim",
        email: "mehedi.pending@bodlo.app",
        profileImage:
          "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=240&q=80",
        phone: "01911-778899",
        address: "Uttara Sector 7, Dhaka 1230",
        location: "Uttara, Dhaka",
        role: "user",
        sellerStatus: "pending",
        businessName: "Mehedi Gadgets BD",
        businessDescription:
          "Selling gently used cameras, lenses, and gaming peripherals.",
        isVerified: false,
        isBanned: false,
      },
      {
        name: "Tanvir Ahmed",
        email: "tanvir.buyer@bodlo.app",
        profileImage:
          "https://images.unsplash.com/photo-1527980965255-d3b416303d12?w=240&q=80",
        phone: "01670-112233",
        address: "House 14, Road 7, Mirpur 10, Dhaka 1216",
        location: "Mirpur, Dhaka",
        role: "user",
        sellerStatus: "none",
        isVerified: false,
        isBanned: false,
      },
      {
        name: "Sadia Islam",
        email: "sadia.buyer@bodlo.app",
        profileImage:
          "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=240&q=80",
        phone: "01755-998877",
        address: "Zindabazar, Sylhet 3100",
        location: "Sylhet",
        role: "user",
        sellerStatus: "none",
        isVerified: false,
        isBanned: false,
      },
    ]);

  // 1b. Sync BetterAuth-expected fields & create credential records in `accounts`
  const seededUsers = [admin, seller1, seller2, pendingSeller, buyer1, buyer2];
  const now = new Date();

  await Promise.all(
    seededUsers.map((u) =>
      db.collection("users").updateOne(
        { _id: u._id },
        {
          $set: {
            emailVerified: true,
            image: u.profileImage || "",
          },
          $unset: { password: "" },
        }
      )
    )
  );

  const accountDocs = await Promise.all(
    seededUsers.map(async (u) => {
      const rawPassword = u.role === "admin" ? adminPassword : devPassword;
      const hashedPassword = await hashPassword(rawPassword);
      return {
        accountId: u._id.toString(),
        providerId: "credential",
        userId: u._id,
        password: hashedPassword,
        createdAt: now,
        updatedAt: now,
      };
    })
  );

  await db.collection("accounts").insertMany(accountDocs);

  // 2. Seed Seller Applications (2 approved + 1 pending)
  const reviewedAt = new Date("2026-12-01T10:30:00Z");
  await SellerApplication.insertMany([
    {
      userId: seller1._id,
      businessName: "Dhaka Tech Vault",
      businessDescription:
        "Verified pre-owned laptops, phones, smartwatches, and audio gear inspected in Mirpur.",
      nidOrDocument: "NID-1995261012345",
      status: "approved",
      reviewedBy: admin._id,
      reviewedAt,
    },
    {
      userId: seller2._id,
      businessName: "Nusrat Pre-Loved Hub",
      businessDescription:
        "Curated furniture, academic books, home appliances, and commuter gear from Dhaka homes.",
      nidOrDocument: "NID-1997261098765",
      status: "approved",
      reviewedBy: admin._id,
      reviewedAt,
    },
    {
      userId: pendingSeller._id,
      businessName: "Mehedi Gadgets BD",
      businessDescription:
        "Selling gently used cameras, lenses, and gaming peripherals from Uttara.",
      nidOrDocument: "NID-1998261045912",
      status: "pending",
    },
  ]);

  // 3. Seed 6 Categories
  const categoryDocs = await Category.insertMany([
    {
      name: "Electronics",
      slug: "electronics",
      icon: "Smartphone",
      description:
        "Smartphones, laptops, cameras, audio gear, and verified smartwatches.",
      image:
        "https://images.unsplash.com/photo-1498049794561-7780e7231661?w=800&q=80",
      isActive: true,
    },
    {
      name: "Furniture",
      slug: "furniture",
      icon: "Sofa",
      description:
        "Study desks, ergonomic chairs, bookshelves, and compact home furniture.",
      image:
        "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&q=80",
      isActive: true,
    },
    {
      name: "Books & Study",
      slug: "books-study",
      icon: "BookOpen",
      description:
        "University textbooks, admission prep guides, novels, and study kits.",
      image:
        "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=800&q=80",
      isActive: true,
    },
    {
      name: "Fashion",
      slug: "fashion",
      icon: "Shirt",
      description:
        "Pre-loved jackets, sneakers, backpacks, watches, and everyday wear.",
      image:
        "https://images.unsplash.com/photo-1489987707025-afc232f7ea0f?w=800&q=80",
      isActive: true,
    },
    {
      name: "Cycles & Sports",
      slug: "cycles-sports",
      icon: "Bike",
      description:
        "Commuter bicycles, helmets, badminton rackets, and fitness equipment.",
      image:
        "https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=800&q=80",
      isActive: true,
    },
    {
      name: "Home Appliances",
      slug: "home-appliances",
      icon: "Lamp",
      description:
        "Microwaves, blenders, air coolers, electric kettles, and room heaters.",
      image:
        "https://images.unsplash.com/photo-1556911220-bff31c812dba?w=800&q=80",
      isActive: true,
    },
  ]);

  const categoryMap = new Map(
    categoryDocs.map((cat) => [cat.name, { id: cat._id, slug: cat.slug }])
  );
  const sellerMap = {
    seller1: seller1._id,
    seller2: seller2._id,
  };

  // 4. Seed 21 Listings (18 approved + 2 pending + 1 sold for the sample delivered order)
  const listingSeeds: SeedListingInput[] = [
    // --- 6 Featured Approved Listings ---
    {
      title: "Apple MacBook Air M1 (8GB/256GB)",
      description:
        "Space Gray MacBook Air M1 with 91% battery health and only 74 cycle counts. Includes original 30W USB-C charger and box.",
      price: 74500,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Banani, Dhaka",
      seller: "seller1",
      status: "approved",
      isFeatured: true,
      isNegotiable: true,
      specifications: {
        Brand: "Apple",
        Processor: "Apple M1",
        RAM: "8GB",
        Storage: "256GB SSD",
        "Battery Health": "91% (74 cycles)",
      },
      views: 420,
      images: [
        "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&q=80",
      ],
    },
    {
      title: "iPhone 13 128GB (Midnight)",
      description:
        "Factory unlocked iPhone 13 in clean condition, 92% battery health, Face ID and True Tone working perfectly.",
      price: 48000,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Mirpur, Dhaka",
      seller: "seller1",
      status: "approved",
      isFeatured: true,
      isNegotiable: false,
      specifications: {
        Brand: "Apple",
        Storage: "128GB",
        "Battery Health": "92%",
        Color: "Midnight",
        "SIM Type": "Factory Unlocked",
      },
      views: 388,
      images: [
        "https://images.unsplash.com/photo-1632661674596-df8be070a5c5?w=800&q=80",
      ],
    },
    {
      title: "Sony WH-1000XM4 Noise-Canceling Headphones",
      description:
        "Excellent ANC headphones with carry case, airplane adapter, and fresh earpads. Lightly used for office calls.",
      price: 19500,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Dhanmondi, Dhaka",
      seller: "seller1",
      status: "approved",
      isFeatured: true,
      isNegotiable: true,
      specifications: {
        Brand: "Sony",
        Type: "Over-Ear ANC",
        Connectivity: "Bluetooth 5.0 / 3.5mm",
        Color: "Black",
      },
      views: 265,
      images: [
        "https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?w=800&q=80",
      ],
    },
    {
      title: "Ergonomic Wooden Study Desk",
      description:
        "Solid engineered-wood desk (4ft x 2ft) with cable tray and side drawer. Ideal for work-from-home setups.",
      price: 6800,
      categoryName: "Furniture",
      condition: "used",
      location: "Dhanmondi, Dhaka",
      seller: "seller2",
      status: "approved",
      isFeatured: true,
      isNegotiable: true,
      specifications: {
        Material: "Engineered Wood & Steel",
        Dimensions: "4ft × 2ft × 2.5ft",
        Color: "Walnut Oak",
        Features: "Cable tray & side drawer",
      },
      views: 192,
      images: [
        "https://images.unsplash.com/photo-1518455027359-f3f8164ba6bd?w=800&q=80",
      ],
    },
    {
      title: "Phoenix Hybrid Commuter Cycle (21-Speed)",
      description:
        "Aluminum frame hybrid bicycle serviced last month. Includes front LED light, stand, and combination lock.",
      price: 16500,
      categoryName: "Cycles & Sports",
      condition: "used",
      location: "Uttara, Dhaka",
      seller: "seller2",
      status: "approved",
      isFeatured: true,
      isNegotiable: true,
      specifications: {
        Brand: "Phoenix",
        Frame: "Aluminum Alloy",
        Gears: "21-Speed Shimano",
        "Wheel Size": "26 inch",
      },
      views: 214,
      images: [
        "https://images.unsplash.com/photo-1532298229144-0ec0c57515c7?w=800&q=80",
      ],
    },
    {
      title: "Canon EOS M50 Mark II + 15-45mm Kit Lens",
      description:
        "Low shutter count mirrorless camera great for vlogging and photography. Comes with extra battery and 64GB SD card.",
      price: 49000,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Chattogram",
      seller: "seller1",
      status: "approved",
      isFeatured: true,
      isNegotiable: false,
      specifications: {
        Brand: "Canon",
        Sensor: "24.1MP APS-C CMOS",
        Lens: "EF-M 15-45mm Kit",
        "Shutter Count": "Under 6,500",
      },
      views: 310,
      images: [
        "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800&q=80",
      ],
    },

    // --- 12 Additional Approved Listings ---
    {
      title: "Lenovo ThinkPad T14 Gen 2 (i5 11th Gen, 16GB)",
      description:
        "Business-grade laptop with 512GB NVMe SSD and sharp FHD display. Great keyboard and long battery life.",
      price: 52000,
      categoryName: "Electronics",
      condition: "refurbished",
      location: "Banani, Dhaka",
      seller: "seller1",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Brand: "Lenovo",
        Processor: "Intel Core i5-1135G7",
        RAM: "16GB",
        Storage: "512GB NVMe SSD",
        Display: "14\" FHD IPS",
      },
      views: 174,
      images: [
        "https://images.unsplash.com/photo-1588872657578-7efd1f1555ed?w=800&q=80",
      ],
    },
    {
      title: "Samsung Galaxy S23 Ultra (12GB/256GB)",
      description:
        "Flagship Android with S-Pen, 200MP camera, and spotless display. Used with Spigen armor case from day one.",
      price: 85000,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Uttara, Dhaka",
      seller: "seller1",
      status: "approved",
      isNegotiable: false,
      specifications: {
        Brand: "Samsung",
        RAM: "12GB",
        Storage: "256GB",
        "Battery Health": "95%",
        "S-Pen": "Included",
      },
      views: 298,
      images: [
        "https://images.unsplash.com/photo-1610945415295-d9bbf067e59c?w=800&q=80",
      ],
    },
    {
      title: "Keychron K2 Mechanical Keyboard (Brown Switches)",
      description:
        "Wireless Bluetooth/USB-C 75% mechanical keyboard with hot-swappable Gateron Brown switches and Mac/Win keycaps.",
      price: 6200,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Mirpur, Dhaka",
      seller: "seller1",
      status: "approved",
      isNegotiable: false,
      specifications: {
        Brand: "Keychron",
        Layout: "75% Compact",
        Switches: "Gateron Brown (Hot-swap)",
        Connectivity: "Bluetooth / USB-C",
      },
      views: 145,
      images: [
        "https://images.unsplash.com/photo-1595225476474-87563907a212?w=800&q=80",
      ],
    },
    {
      title: "Mesh Ergonomic Office Chair",
      description:
        "Breathable high-back mesh chair with adjustable lumbar support, armrests, and smooth hydraulic lift.",
      price: 7500,
      categoryName: "Furniture",
      condition: "used",
      location: "Mirpur, Dhaka",
      seller: "seller2",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Material: "Breathable Mesh & Nylon Base",
        Dimensions: "24in × 24in × 46in",
        Color: "Charcoal Black",
        Adjustability: "Lumbar & Height",
      },
      views: 158,
      images: [
        "https://images.unsplash.com/photo-1580480055273-228ff5388ef8?w=800&q=80",
      ],
    },
    {
      title: "Minimalist 5-Tier Wooden Bookshelf",
      description:
        "Compact vertical bookshelf made of seasoned teak-finish board. Holds over 60 books neatly.",
      price: 5400,
      categoryName: "Furniture",
      condition: "used",
      location: "Sylhet",
      seller: "seller2",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Material: "Teak-Finish Laminated Board",
        Dimensions: "2.5ft × 1ft × 5.5ft",
        Capacity: "60+ books",
        Tiers: "5 shelves",
      },
      views: 92,
      images: [
        "https://images.unsplash.com/photo-1594620302200-9a762244a156?w=800&q=80",
      ],
    },
    {
      title: "CSE Undergraduate Textbook Bundle (7 Books)",
      description:
        "Includes CLRS Algorithms, Operating System Concepts, Computer Networks, and DBMS in neat condition with minimal highlights.",
      price: 4500,
      categoryName: "Books & Study",
      condition: "used",
      location: "Dhanmondi, Dhaka",
      seller: "seller2",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Subjects: "Algorithms, OS, Networks, DBMS",
        Quantity: "7 Books",
        Format: "Paperback",
        "Condition Note": "Minimal pencil highlights",
      },
      views: 132,
      images: [
        "https://images.unsplash.com/photo-1495446815901-a7297e633e8d?w=800&q=80",
      ],
    },
    {
      title: "IELTS Cambridge Prep Set (Books 12-18)",
      description:
        "Complete 7-book Cambridge IELTS academic practice collection with clean unused answer sheets.",
      price: 4600,
      categoryName: "Books & Study",
      condition: "like-new",
      location: "Chattogram",
      seller: "seller2",
      status: "approved",
      isNegotiable: false,
      specifications: {
        Publisher: "Cambridge",
        Edition: "Books 12–18 (Academic)",
        Quantity: "7 Books",
        "Answer Sheets": "Unused",
      },
      views: 118,
      images: [
        "https://images.unsplash.com/photo-1512820790803-83ca734da794?w=800&q=80",
      ],
    },
    {
      title: "Herschel Little America Laptop Backpack (25L)",
      description:
        "Classic navy canvas backpack with padded 15-inch laptop sleeve and magnetic strap closures.",
      price: 4900,
      categoryName: "Fashion",
      condition: "like-new",
      location: "Banani, Dhaka",
      seller: "seller2",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Brand: "Herschel",
        Capacity: "25L",
        Material: "Heavyweight Canvas",
        Color: "Navy",
      },
      views: 87,
      images: [
        "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800&q=80",
      ],
    },
    {
      title: "Genuine Leather Biker Jacket (Size L)",
      description:
        "Warm matte black leather jacket worn twice during winter. No scuffs or zipper issues.",
      price: 7800,
      categoryName: "Fashion",
      condition: "like-new",
      location: "Uttara, Dhaka",
      seller: "seller2",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Material: "Genuine Leather",
        Size: "L",
        Color: "Matte Black",
        "Times Worn": "2",
      },
      views: 109,
      images: [
        "https://images.unsplash.com/photo-1551028719-00167b16eac5?w=800&q=80",
      ],
    },
    {
      title: "Yonex Astrox Badminton Racket Pair + Bag",
      description:
        "Two original strung Yonex rackets with thermal carry bag and a tube of feather shuttlecocks.",
      price: 5800,
      categoryName: "Cycles & Sports",
      condition: "used",
      location: "Sylhet",
      seller: "seller2",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Brand: "Yonex",
        Model: "Astrox Pair",
        Included: "Thermal Bag & Shuttles",
      },
      views: 76,
      images: [
        "https://images.unsplash.com/photo-1626224583764-f87db24ac4ea?w=800&q=80",
      ],
    },
    {
      title: "Walton 25L Digital Microwave Oven",
      description:
        "Clean stainless interior microwave with grill and defrost modes. Works smoothly and comes with glass turntable.",
      price: 8500,
      categoryName: "Home Appliances",
      condition: "used",
      location: "Chattogram",
      seller: "seller2",
      status: "approved",
      isNegotiable: true,
      specifications: {
        Brand: "Walton",
        Capacity: "25 Liters",
        Modes: "Microwave, Grill, Defrost",
        Interior: "Stainless Steel",
      },
      views: 115,
      images: [
        "https://images.unsplash.com/photo-1574269909862-7e1d70bb8078?w=800&q=80",
      ],
    },
    {
      title: "Philips Air Purifier Series 1000i",
      description:
        "HEPA filter air purifier for bedrooms up to 32 sqm. Filter has 70% life remaining and runs very quietly.",
      price: 14500,
      categoryName: "Home Appliances",
      condition: "like-new",
      location: "Banani, Dhaka",
      seller: "seller2",
      status: "approved",
      isNegotiable: false,
      specifications: {
        Brand: "Philips",
        Coverage: "Up to 32 sqm",
        Filter: "True HEPA (70% remaining)",
      },
      views: 141,
      images: [
        "https://images.unsplash.com/photo-1585771724684-38269d6639fd?w=800&q=80",
      ],
    },

    // --- 2 Pending Listings (for Admin Moderation Queue) ---
    {
      title: "iPad Air 5th Gen M1 (64GB Wi-Fi)",
      description:
        "Starlight iPad Air 5th Gen with tempered glass protector installed. Box and charger included.",
      price: 46000,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Uttara, Dhaka",
      seller: "seller1",
      status: "pending",
      isNegotiable: true,
      specifications: {
        Brand: "Apple",
        Processor: "Apple M1",
        Storage: "64GB Wi-Fi",
        Color: "Starlight",
      },
      views: 12,
      images: [
        "https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=800&q=80",
      ],
    },
    {
      title: "Adjustable Dumbbell Set (20kg Pair)",
      description:
        "Rubber-coated home gym dumbbell set with steel connector rod for barbell workouts.",
      price: 5200,
      categoryName: "Cycles & Sports",
      condition: "used",
      location: "Mirpur, Dhaka",
      seller: "seller2",
      status: "pending",
      isNegotiable: true,
      specifications: {
        Weight: "20kg Pair (Adjustable)",
        Material: "Rubber-Coated Iron",
        Included: "Steel Connector Rod",
      },
      views: 8,
      images: [
        "https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?w=800&q=80",
      ],
    },

    // --- 1 Sold Listing (linked to Sample Delivered Order) ---
    {
      title: "Samsung Galaxy Watch 6 Classic (47mm)",
      description:
        "Rotating bezel stainless steel smartwatch with charger and extra silicone strap. Sold via Bodlo SSLCommerz Checkout.",
      price: 15500,
      categoryName: "Electronics",
      condition: "like-new",
      location: "Mirpur, Dhaka",
      seller: "seller1",
      status: "sold",
      isNegotiable: false,
      specifications: {
        Brand: "Samsung",
        Size: "47mm",
        Color: "Silver Stainless",
        Included: "Charger & extra strap",
      },
      views: 305,
      images: [
        "https://cdn.21st.dev/assets/mirror/28/28e27275a891ec6d60870046a3c2031a521b4ca4c02ea8bdaf2bb29b5c7c713d.png",
      ],
    },
  ];

  const insertedListings = await Listing.insertMany(
    listingSeeds.map((item) => {
      const cat = categoryMap.get(item.categoryName);
      if (!cat) {
        throw new Error(`Missing seeded category: ${item.categoryName}`);
      }
      return {
        title: item.title,
        description: item.description,
        images: item.images,
        price: item.price,
        currency: "BDT",
        categoryId: cat.id,
        categorySlug: cat.slug,
        condition: item.condition,
        location: item.location,
        sellerId: sellerMap[item.seller],
        status: item.status,
        isFeatured: Boolean(item.isFeatured),
        isNegotiable: item.isNegotiable,
        specifications: item.specifications,
        views: item.views,
      };
    })
  );

  const approvedListings = insertedListings.filter(
    (l) => l.status === "approved"
  );
  const soldListing = insertedListings.find((l) => l.status === "sold");
  if (!soldListing) {
    throw new Error("Expected seeded sold listing to exist.");
  }

  // Populate realistic buyer wishlists
  await Promise.all([
    User.findByIdAndUpdate(buyer1._id, {
      wishlist: approvedListings.slice(0, 3).map((l) => l._id),
    }),
    User.findByIdAndUpdate(buyer2._id, {
      wishlist: approvedListings.slice(3, 5).map((l) => l._id),
    }),
  ]);

  // 5. Sample Delivered Order, Verified Payment, Review, Messages & Notifications
  const deliveredOrder = await Order.create({
    buyerId: buyer1._id,
    sellerId: seller1._id,
    listingId: soldListing._id,
    amount: soldListing.price,
    status: "delivered",
    paymentStatus: "paid",
    shippingAddress: "House 14, Road 7, Mirpur 10, Dhaka 1216",
  });

  await Payment.create({
    orderId: deliveredOrder._id,
    transactionId: "BODLO_TXN_SEED_001",
    amount: soldListing.price,
    method: "sslcommerz",
    provider: "sslcommerz",
    status: "paid",
    valId: "BODLO_VAL_SEED_001",
    bankTranId: "BODLO_BANK_SEED_001",
    cardType: "BKASH",
    gatewayResponse: {
      currency: "BDT",
      receiptNumber: "BODLO-RCPT-2026-0001",
      verified: true,
    },
  });

  await Review.create({
    orderId: deliveredOrder._id,
    reviewerId: buyer1._id,
    sellerId: seller1._id,
    listingId: soldListing._id,
    rating: 5,
    comment:
      "Item matched the description completely and arrived in Mirpur the same evening. Smooth checkout on Bodlo!",
  });

  await Message.insertMany([
    {
      listingId: approvedListings[1]._id,
      senderId: buyer1._id,
      receiverId: seller1._id,
      text: "Assalamu alaikum! Is the iPhone 13 battery health still above 90%?",
    },
    {
      listingId: approvedListings[1]._id,
      senderId: seller1._id,
      receiverId: buyer1._id,
      text: "Walaikum assalam! Yes, 92% battery health with original box and cable included.",
    },
  ]);

  await Notification.insertMany([
    {
      userId: seller1._id,
      type: "listing_approved",
      message:
        'Your listing "Apple MacBook Air M1 (8GB/256GB)" has been approved and is now live on Bodlo.',
      isRead: false,
    },
    {
      userId: seller1._id,
      type: "order_confirmed",
      message:
        'Order delivered for "Samsung Galaxy Watch 6 Classic (47mm)" (৳15,500). Payment verified.',
      isRead: true,
    },
    {
      userId: buyer1._id,
      type: "price_drop",
      message:
        'Price drop alert: "Ergonomic Wooden Study Desk" on your wishlist is now available for ৳6,800.',
      isRead: false,
    },
  ]);

  const pendingCount = insertedListings.filter(
    (l) => l.status === "pending"
  ).length;

  console.log("Seed completed successfully:");
  console.log({
    users: seededUsers.length,
    betterAuthAccounts: accountDocs.length,
    sellerApplications: 3,
    categories: categoryDocs.length,
    listingsTotal: insertedListings.length,
    approvedListings: approvedListings.length,
    pendingListings: pendingCount,
    soldListings: 1,
    orders: 1,
    payments: 1,
    reviews: 1,
    messages: 2,
    notifications: 3,
  });

  if (process.env.SEED_DEFAULT_PASSWORD || process.env.SEED_ADMIN_PASSWORD) {
    console.log("\nSeeded accounts using passwords from environment variables.");
  } else {
    console.log("\nDevelopment login credentials (password for all accounts):", devPassword);
  }
  console.log("  Admin:           admin@bodlo.app");
  console.log("  Approved Seller: rafiq.seller@bodlo.app");
  console.log("  Approved Seller: nusrat.seller@bodlo.app");
  console.log("  Pending Seller:  mehedi.pending@bodlo.app");
  console.log("  Buyer:           tanvir.buyer@bodlo.app");
  console.log("  Buyer:           sadia.buyer@bodlo.app");
}

seed()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
