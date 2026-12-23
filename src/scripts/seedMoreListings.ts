import "dotenv/config";
import mongoose, { type Types } from "mongoose";
import { connectDB } from "../config/db.js";
import { Category } from "../modules/categories/category.model.js";
import {
  Listing,
  type ListingCondition,
  type ListingStatus,
} from "../modules/listings/listing.model.js";
import { User } from "../modules/users/user.model.js";

type SellerKey = "seller1" | "seller2";
type CategorySlug =
  | "electronics"
  | "furniture"
  | "books-study"
  | "fashion"
  | "cycles-sports"
  | "home-appliances";

interface ExtraListingSeed {
  title: string;
  description: string;
  price: number;
  categorySlug: CategorySlug;
  condition: ListingCondition;
  location: string;
  seller: SellerKey;
  status: ListingStatus;
  isFeatured?: boolean;
  isNegotiable: boolean;
  specifications: Record<string, string>;
  views: number;
}

interface UnsplashSearchResponse {
  results?: Array<{
    urls?: {
      raw?: string;
      regular?: string;
    };
  }>;
}

const VERIFIED_FALLBACK_IMAGES: Record<CategorySlug, readonly string[]> = {
  electronics: [
    "https://images.unsplash.com/photo-1498049794561-7780e7231661?w=800&q=80",
    "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&q=80",
    "https://images.unsplash.com/photo-1632661674596-df8be070a5c5?w=800&q=80",
    "https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?w=800&q=80",
  ],
  furniture: [
    "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=800&q=80",
  ],
  "books-study": [
    "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=800&q=80",
  ],
  fashion: [
    "https://images.unsplash.com/photo-1489987707025-afc232f7ea0f?w=800&q=80",
  ],
  "cycles-sports": [
    "https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=800&q=80",
  ],
  "home-appliances": [
    "https://images.unsplash.com/photo-1556911220-bff31c812dba?w=800&q=80",
  ],
};

const UNSPLASH_QUERIES: Record<CategorySlug, string> = {
  electronics: "laptop smartphone headphones gadget",
  furniture: "wooden desk office chair sofa furniture",
  "books-study": "books textbook study desk",
  fashion: "jacket sneakers backpack clothing",
  "cycles-sports": "bicycle badminton fitness dumbbell",
  "home-appliances": "kitchen appliance microwave blender kettle",
};

function getVerifiedFallbackImage(item: ExtraListingSeed): string {
  const pool = VERIFIED_FALLBACK_IMAGES[item.categorySlug];
  if (item.categorySlug !== "electronics") {
    return pool[0];
  }
  const lower = item.title.toLowerCase();
  if (/macbook|thinkpad|pavilion|dell|laptop|monitor|ipad/.test(lower)) {
    return pool[1];
  }
  if (/iphone|galaxy|pixel|redmi|phone/.test(lower)) {
    return pool[2];
  }
  if (/headphone|airpods|speaker|sony wh|jbl|audio/.test(lower)) {
    return pool[3];
  }
  return pool[0];
}

async function fetchUnsplashPools(
  accessKey: string
): Promise<Partial<Record<CategorySlug, string[]>>> {
  const pools: Partial<Record<CategorySlug, string[]>> = {};
  const slugs = Object.keys(UNSPLASH_QUERIES) as CategorySlug[];

  for (const slug of slugs) {
    const url = new URL("https://api.unsplash.com/search/photos");
    url.searchParams.set("query", UNSPLASH_QUERIES[slug]);
    url.searchParams.set("per_page", "20");
    url.searchParams.set("orientation", "landscape");

    try {
      const response = await fetch(url, {
        headers: {
          Authorization: `Client-ID ${accessKey}`,
          "Accept-Version": "v1",
        },
      });

      if (!response.ok) {
        console.warn(
          `[Unsplash] ${slug} returned HTTP ${response.status}; using verified fallback URLs for this category.`
        );
        continue;
      }

      const data = (await response.json()) as UnsplashSearchResponse;
      const urls = (data.results ?? [])
        .map((photo) => {
          if (photo.urls?.raw) {
            const sep = photo.urls.raw.includes("?") ? "&" : "?";
            return `${photo.urls.raw}${sep}w=800&h=600&fit=crop&q=80&auto=format`;
          }
          return photo.urls?.regular ?? null;
        })
        .filter((u): u is string => Boolean(u));

      if (urls.length > 0) {
        pools[slug] = urls;
        console.log(`[Unsplash] Loaded ${urls.length} photos for "${slug}".`);
      }
    } catch (err) {
      console.warn(
        `[Unsplash] Failed fetching "${slug}":`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return pools;
}

const EXTRA_LISTINGS: ExtraListingSeed[] = [
  // === Electronics (14: 10 approved, 2 pending, 1 sold, 1 rejected) ===
  {
    title: "MacBook Air M2 13-inch (8GB/256GB)",
    description:
      "Midnight MacBook Air M2 bought for university coursework. Battery health 96%, cycle count 48, includes original MagSafe 3 charger and box.",
    price: 112000,
    categorySlug: "electronics",
    condition: "like-new",
    location: "Gulshan 2, Dhaka",
    seller: "seller1",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { Chip: "Apple M2", RAM: "8GB", Storage: "256GB SSD", Battery: "96%" },
    views: 312,
  },
  {
    title: "Lenovo ThinkPad X1 Carbon Gen 9",
    description:
      "Business-grade ultrabook with Intel Core i7 11th Gen, 16GB RAM, and 512GB NVMe SSD. Slight lid scuff, crisp FHD+ screen and fingerprint reader.",
    price: 78000,
    categorySlug: "electronics",
    condition: "good",
    location: "Mirpur 10, Dhaka",
    seller: "seller1",
    status: "approved",
    isNegotiable: true,
    specifications: { Processor: "Core i7-1165G7", RAM: "16GB", Storage: "512GB SSD", Weight: "1.13 kg" },
    views: 194,
  },
  {
    title: "HP Pavilion 15 Ryzen 5 5500U",
    description:
      "Everyday coding and office laptop upgraded to 16GB RAM. Charger included, battery holds 3.5 hours during light browsing.",
    price: 52000,
    categorySlug: "electronics",
    condition: "used",
    location: "Chattogram",
    seller: "seller1",
    status: "approved",
    isNegotiable: true,
    specifications: { Processor: "Ryzen 5 5500U", RAM: "16GB", Storage: "512GB SSD", Screen: "15.6\" FHD" },
    views: 147,
  },
  {
    title: "Dell XPS 13 9310 Touchscreen",
    description:
      "Professionally refurbished Dell XPS 13 with fresh thermal paste and verified battery replacement. Slim aluminum build with 4-sided InfinityEdge display.",
    price: 89000,
    categorySlug: "electronics",
    condition: "refurbished",
    location: "Banani, Dhaka",
    seller: "seller1",
    status: "approved",
    isNegotiable: false,
    specifications: { Processor: "Core i7-1185G7", RAM: "16GB", Storage: "512GB SSD", Display: "FHD+ Touch" },
    views: 163,
  },
  {
    title: "iPhone 15 128GB Blue (Battery 94%)",
    description:
      "Singapore variant iPhone 15 with box, braided USB-C cable, and two silicone cases. Zero scratches on screen or frame.",
    price: 76000,
    categorySlug: "electronics",
    condition: "like-new",
    location: "Dhanmondi, Dhaka",
    seller: "seller1",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { Storage: "128GB", Color: "Blue", Battery: "94%", Variant: "SG / eSIM+Nano" },
    views: 389,
  },
  {
    title: "Samsung Galaxy S23 Ultra 256GB",
    description:
      "Phantom Black Galaxy S23 Ultra with working S Pen, 45W adapter, and full box. Clean IMEI, never opened or repaired.",
    price: 84000,
    categorySlug: "electronics",
    condition: "good",
    location: "Uttara Sector 7, Dhaka",
    seller: "seller1",
    status: "approved",
    isNegotiable: true,
    specifications: { RAM: "12GB", Storage: "256GB", Color: "Phantom Black", Warranty: "Expired" },
    views: 271,
  },
  {
    title: "Google Pixel 7a 128GB Charcoal",
    description:
      "Smooth 90Hz OLED and flagship camera for the price. Light micro-marks near charging port, includes Spigen rugged cover.",
    price: 34500,
    categorySlug: "electronics",
    condition: "used",
    location: "Sylhet",
    seller: "seller1",
    status: "approved",
    isNegotiable: true,
    specifications: { Chip: "Tensor G2", RAM: "8GB", Storage: "128GB", Display: "6.1\" 90Hz" },
    views: 158,
  },
  {
    title: "Xiaomi Redmi Note 13 Pro 5G",
    description:
      "Boxed unit opened only for inspection, official global firmware, 67W fast charger and clear case untouched.",
    price: 25500,
    categorySlug: "electronics",
    condition: "new",
    location: "Rajshahi",
    seller: "seller1",
    status: "approved",
    isNegotiable: false,
    specifications: { Camera: "200MP", RAM: "8GB", Storage: "256GB", Charging: "67W" },
    views: 129,
  },
  {
    title: "Sony WH-1000XM4 Wireless Headphones",
    description:
      "Industry-leading active noise cancelling headphones with hard carrying case, airline adapter, and 3.5mm cable. Ear pads freshly cleaned.",
    price: 21500,
    categorySlug: "electronics",
    condition: "like-new",
    location: "Bashundhara R/A, Dhaka",
    seller: "seller1",
    status: "approved",
    isNegotiable: true,
    specifications: { Connectivity: "Bluetooth 5.0", ANC: "Yes", Battery: "Up to 30h", Color: "Black" },
    views: 224,
  },
  {
    title: "Apple AirPods Pro (2nd Gen) USB-C",
    description:
      "Cleaned and tip-replaced AirPods Pro 2nd Gen with MagSafe USB-C charging case. Verified serial number available on pickup.",
    price: 18500,
    categorySlug: "electronics",
    condition: "refurbished",
    location: "Mirpur 2, Dhaka",
    seller: "seller1",
    status: "pending",
    isNegotiable: false,
    specifications: { Chip: "H2", Case: "USB-C MagSafe", WaterResistance: "IP54" },
    views: 14,
  },
  {
    title: "JBL Charge 5 Portable Speaker",
    description:
      "Deep bass Bluetooth speaker with built-in power bank and IP67 rating. Used mostly indoors for music sessions.",
    price: 12800,
    categorySlug: "electronics",
    condition: "good",
    location: "Mohammadpur, Dhaka",
    seller: "seller1",
    status: "sold",
    isNegotiable: false,
    specifications: { Rating: "IP67", Output: "40W RMS", Playtime: "20h", Color: "Teal" },
    views: 186,
  },
  {
    title: "iPad Air 5th Gen M1 64GB Wi-Fi",
    description:
      "Space Gray iPad Air M1 with tempered glass installed since day one. Ideal for note-taking, Procreate, and lectures.",
    price: 54000,
    categorySlug: "electronics",
    condition: "like-new",
    location: "Khulna",
    seller: "seller1",
    status: "pending",
    isNegotiable: true,
    specifications: { Chip: "Apple M1", Storage: "64GB", Screen: "10.9\" Liquid Retina" },
    views: 9,
  },
  {
    title: "LG 24-inch IPS 100Hz Monitor",
    description:
      "Full HD frameless IPS monitor suitable for coding and light gaming. Minor scratch on stand base, zero dead pixels.",
    price: 13500,
    categorySlug: "electronics",
    condition: "fair",
    location: "Mirpur 12, Dhaka",
    seller: "seller1",
    status: "approved",
    isNegotiable: true,
    specifications: { Size: "23.8\"", Panel: "IPS", RefreshRate: "100Hz", Ports: "HDMI, VGA" },
    views: 112,
  },
  {
    title: "Canon EOS 200D Mark II Kit Lens",
    description:
      "Entry-level DSLR with 18-55mm STM lens and camera bag. Pending clearer shutter-count verification photos.",
    price: 46000,
    categorySlug: "electronics",
    condition: "used",
    location: "Narayanganj",
    seller: "seller1",
    status: "rejected",
    isNegotiable: true,
    specifications: { Sensor: "24.1MP APS-C", Video: "4K", Lens: "18-55mm STM" },
    views: 6,
  },

  // === Furniture (13: 8 approved, 2 pending, 2 sold, 1 rejected) ===
  {
    title: "Solid Sheesham Wood Study Desk (4ft)",
    description:
      "Sturdy handcrafted computer and study desk with two side drawers and smooth matte polish. Easy fit for dual monitors.",
    price: 9500,
    categorySlug: "furniture",
    condition: "good",
    location: "Dhanmondi, Dhaka",
    seller: "seller2",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { Material: "Sheesham Wood", Dimensions: "48×24×30 in", Drawers: "2" },
    views: 243,
  },
  {
    title: "Ergonomic Mesh Office Chair with Headrest",
    description:
      "Breathable mesh back chair with adjustable lumbar support, tilt lock, and smooth gas lift. Barely used during 6 months WFH.",
    price: 11200,
    categorySlug: "furniture",
    condition: "like-new",
    location: "Banani, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Back: "Mesh", Lumbar: "Adjustable", WeightCapacity: "120 kg" },
    views: 198,
  },
  {
    title: "5-Tier Wooden Bookshelf Walnut Finish",
    description:
      "Tall vertical bookshelf holding 80+ textbooks comfortably. Dismantles cleanly for CNG or pickup transport.",
    price: 6800,
    categorySlug: "furniture",
    condition: "used",
    location: "Mirpur 10, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Shelves: "5", Color: "Walnut", Height: "68 in" },
    views: 132,
  },
  {
    title: "Compact 3-Seater Fabric Sofa Grey",
    description:
      "Clean charcoal-grey linen sofa with removable washable cushion covers. Smoke-free, pet-free apartment.",
    price: 24500,
    categorySlug: "furniture",
    condition: "good",
    location: "Uttara Sector 11, Dhaka",
    seller: "seller2",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { Seating: "3 Persons", Fabric: "Linen Blend", Width: "74 in" },
    views: 205,
  },
  {
    title: "Queen Size Segun Wood Bed Frame",
    description:
      "Heavy Chittagong teak frame (5×7 ft) with slatted plywood base. Mattress not included; pickup buyer arranges van.",
    price: 28000,
    categorySlug: "furniture",
    condition: "used",
    location: "Chattogram",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Wood: "Segun (Teak)", Size: "5×7 ft", Storage: "No" },
    views: 176,
  },
  {
    title: "Foldable Floor Laptop Table Bamboo",
    description:
      "Unused gift laptop tray with tilt adjustment, cooling vents, and small side drawer. Great for hostel or bed study.",
    price: 1450,
    categorySlug: "furniture",
    condition: "new",
    location: "Sylhet",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Material: "Bamboo", Foldable: "Yes", Width: "55 cm" },
    views: 94,
  },
  {
    title: "4-Door Wardrobe Melamine Finish",
    description:
      "Spacious family almirah with full hanging rod, inner locker drawer, and mirror panel. Minor corner peel on bottom kickplate.",
    price: 18500,
    categorySlug: "furniture",
    condition: "fair",
    location: "Mohammadpur, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Doors: "4", Material: "Laminated Board", Mirror: "Yes" },
    views: 118,
  },
  {
    title: "Minimalist Coffee Table Tempered Glass",
    description:
      "8mm beveled tempered glass top over matte black powder-coated steel frame. No chips or deep scratches.",
    price: 5200,
    categorySlug: "furniture",
    condition: "like-new",
    location: "Bashundhara R/A, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Top: "Tempered Glass", Frame: "Steel", Shape: "Rectangular" },
    views: 109,
  },
  {
    title: "4-Chair Dining Table Set Oak",
    description:
      "Compact apartment dining set with cushioned fabric chairs. Moving abroad, urgent sale already completed.",
    price: 22000,
    categorySlug: "furniture",
    condition: "used",
    location: "Gulshan 1, Dhaka",
    seller: "seller2",
    status: "sold",
    isNegotiable: false,
    specifications: { Chairs: "4", Finish: "Natural Oak", Dimensions: "48×30 in" },
    views: 215,
  },
  {
    title: "Metal Loft Bunk Bed Single",
    description:
      "Freshly powder-coated steel bunk frame with safety guardrails and welded ladder. Ideal for shared student flats.",
    price: 14000,
    categorySlug: "furniture",
    condition: "refurbished",
    location: "Rajshahi",
    seller: "seller2",
    status: "pending",
    isNegotiable: true,
    specifications: { Material: "Mild Steel", Size: "Single × 2", Color: "Matte Black" },
    views: 11,
  },
  {
    title: "Swivel Bar Stools (Set of 2)",
    description:
      "Height-adjustable PU leather kitchen island stools with chrome footrests. Both hydraulic pumps tested smooth.",
    price: 4600,
    categorySlug: "furniture",
    condition: "good",
    location: "Khulna",
    seller: "seller2",
    status: "sold",
    isNegotiable: false,
    specifications: { Quantity: "2", Upholstery: "PU Leather", Adjustable: "Yes" },
    views: 87,
  },
  {
    title: "Bedside Drawers Nightstand White",
    description:
      "Two-drawer white bedside cabinet. Light surface marks near handle, sturdy runners.",
    price: 3200,
    categorySlug: "furniture",
    condition: "fair",
    location: "Mirpur 1, Dhaka",
    seller: "seller2",
    status: "pending",
    isNegotiable: true,
    specifications: { Drawers: "2", Color: "Matte White", Height: "20 in" },
    views: 7,
  },
  {
    title: "Broken Hinges Shoe Rack (Repairable)",
    description:
      "Old particle-board shoe cabinet missing hinge screws and proper product photos.",
    price: 950,
    categorySlug: "furniture",
    condition: "fair",
    location: "Gazipur",
    seller: "seller2",
    status: "rejected",
    isNegotiable: true,
    specifications: { Material: "Particle Board", Tiers: "3" },
    views: 4,
  },

  // === Books & Study (13: 9 approved, 2 pending, 1 sold, 1 rejected) ===
  {
    title: "Introduction to Algorithms (CLRS 4th Ed.)",
    description:
      "Clean paperback copy used for one CSE algorithms semester. No torn pages, very minimal pencil underlining in Chapter 4.",
    price: 1650,
    categorySlug: "books-study",
    condition: "like-new",
    location: "Nilkhet, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Edition: "4th", Binding: "Paperback", Subject: "Computer Science" },
    views: 214,
  },
  {
    title: "Clean Code by Robert C. Martin",
    description:
      "Essential software engineering read with clean spine and crisp pages. Ideal for junior devs and CS undergraduates.",
    price: 650,
    categorySlug: "books-study",
    condition: "used",
    location: "Dhanmondi, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Author: "Robert C. Martin", Language: "English", Pages: "464" },
    views: 178,
  },
  {
    title: "Deep Learning by Goodfellow & Bengio",
    description:
      "Thick hardcover reference for neural networks, CNNs, RNNs, and optimization. Barely flipped through, kept in dust cover.",
    price: 1800,
    categorySlug: "books-study",
    condition: "good",
    location: "Mirpur 10, Dhaka",
    seller: "seller2",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { Authors: "Goodfellow, Bengio, Courville", Format: "Hardcover", Pages: "800" },
    views: 239,
  },
  {
    title: "Designing Data-Intensive Applications",
    description:
      "Martin Kleppmann's distributed systems classic in crisp condition. No highlighter marks.",
    price: 1400,
    categorySlug: "books-study",
    condition: "like-new",
    location: "Bashundhara R/A, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Author: "Martin Kleppmann", Publisher: "O'Reilly", Binding: "Paperback" },
    views: 192,
  },
  {
    title: "BUET & DU Admission Question Bank Set",
    description:
      "Complete 4-book engineering & Ka-unit preparation bundle with solved past papers. Great value for HSC candidates.",
    price: 900,
    categorySlug: "books-study",
    condition: "used",
    location: "Farmgate, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Volumes: "4 Books", Target: "Engineering / DU A-Unit" },
    views: 165,
  },
  {
    title: "IELTS Cambridge 14–19 Full Bundle",
    description:
      "Brand-new sealed academic IELTS practice set with QR links to audio transcripts.",
    price: 1500,
    categorySlug: "books-study",
    condition: "new",
    location: "Uttara Sector 4, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Track: "Academic", Volumes: "6 Books (14–19)" },
    views: 284,
  },
  {
    title: "Atomic Habits by James Clear (Hardcover)",
    description:
      "Gift edition hardcover read once and stored cleanly on shelf.",
    price: 550,
    categorySlug: "books-study",
    condition: "like-new",
    location: "Sylhet",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Format: "Hardcover", Genre: "Self-Help", Pages: "320" },
    views: 121,
  },
  {
    title: "Management Information Systems (Laudon)",
    description:
      "MIS 17th Global Edition used for BBA/MIS coursework. Light shelf wear on corners, neat interior.",
    price: 1100,
    categorySlug: "books-study",
    condition: "good",
    location: "Chattogram",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Authors: "Kenneth & Jane Laudon", Edition: "17th Global" },
    views: 142,
  },
  {
    title: "Casio fx-991EX ClassWiz Calculator",
    description:
      "Original non-programmable scientific calculator allowed in university exams. Slide cover included, fresh LR44 battery.",
    price: 1850,
    categorySlug: "books-study",
    condition: "used",
    location: "Rajshahi",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Brand: "Casio", Model: "fx-991EX", Power: "Solar + Battery" },
    views: 154,
  },
  {
    title: "Complete Humayun Ahmed Himu Collection",
    description:
      "Box set of classic Bengali novels in readable pre-loved shape. Some spine creasing.",
    price: 2600,
    categorySlug: "books-study",
    condition: "fair",
    location: "Mohammadpur, Dhaka",
    seller: "seller2",
    status: "sold",
    isNegotiable: false,
    specifications: { Language: "Bengali", Author: "Humayun Ahmed", Set: "Complete" },
    views: 201,
  },
  {
    title: "Wacom One Small Pen Tablet CTL-472",
    description:
      "Refurbished drawing tablet with pressure-sensitive stylus, USB cable, and 3 spare nibs. Works seamlessly with Windows & Mac.",
    price: 3900,
    categorySlug: "books-study",
    condition: "refurbished",
    location: "Khulna",
    seller: "seller1",
    status: "pending",
    isNegotiable: true,
    specifications: { Brand: "Wacom", Model: "CTL-472", PressureLevels: "2048" },
    views: 13,
  },
  {
    title: "Architecture Drafting Board A2 Size",
    description:
      "Smooth laminated A2 drawing board with adjustable parallel ruler. Used two semesters by architecture student.",
    price: 2400,
    categorySlug: "books-study",
    condition: "good",
    location: "Mirpur 6, Dhaka",
    seller: "seller2",
    status: "pending",
    isNegotiable: true,
    specifications: { Size: "A2", Material: "Laminated MDF", Ruler: "Included" },
    views: 8,
  },
  {
    title: "Photocopied Exam Notes Bundle",
    description:
      "Handwritten spiral-bound notes rejected due to copyright and listing quality policy.",
    price: 200,
    categorySlug: "books-study",
    condition: "fair",
    location: "Bogura",
    seller: "seller2",
    status: "rejected",
    isNegotiable: false,
    specifications: { Format: "Spiral Copy", Pages: "120" },
    views: 3,
  },

  // === Fashion (13: 9 approved, 1 pending, 2 sold, 1 rejected) ===
  {
    title: "Men's Denim Trucker Jacket (Size L)",
    description:
      "Mid-wash heavy cotton denim jacket worn only twice last winter. Crisp metal buttons, zero fading.",
    price: 1950,
    categorySlug: "fashion",
    condition: "like-new",
    location: "Dhanmondi, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Size: "L", Material: "100% Cotton Denim", Color: "Indigo Wash" },
    views: 146,
  },
  {
    title: "Converse Chuck Taylor All Star (EU 42)",
    description:
      "Classic black high-top canvas sneakers, clean rubber toe cap and laces, sole grip still around 85%.",
    price: 3600,
    categorySlug: "fashion",
    condition: "good",
    location: "Banani, Dhaka",
    seller: "seller2",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { Size: "EU 42 / UK 8", Style: "High Top", Color: "Black" },
    views: 229,
  },
  {
    title: "Leather Messenger Laptop Bag 15.6\"",
    description:
      "Full-grain tan cowhide satchel with padded laptop sleeve, brass buckles, and detachable shoulder strap. Unused with tags.",
    price: 3200,
    categorySlug: "fashion",
    condition: "new",
    location: "Gulshan 2, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Capacity: "15.6\" Laptop", Material: "Genuine Leather", Color: "Tan" },
    views: 171,
  },
  {
    title: "Cotton Handloom Jamdani Saree",
    description:
      "Pastel mint-green Dhaka Jamdani with subtle gold border, worn once at a family reception and dry-cleaned.",
    price: 5800,
    categorySlug: "fashion",
    condition: "like-new",
    location: "Uttara Sector 3, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Fabric: "Handloom Cotton", Length: "12 Haat", Color: "Mint Green" },
    views: 204,
  },
  {
    title: "Herschel Classic Backpack 24L Navy",
    description:
      "Lightweight everyday university backpack with clean striped lining and sturdy zippers.",
    price: 2900,
    categorySlug: "fashion",
    condition: "used",
    location: "Mirpur 10, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Capacity: "24L", Color: "Navy", LaptopSleeve: "15\"" },
    views: 138,
  },
  {
    title: "Women's Oversized Wool Winter Coat (M)",
    description:
      "Warm camel double-breasted trench coat ideal for Dhaka winters or Sylhet trips. Dry-cleaned before listing.",
    price: 3400,
    categorySlug: "fashion",
    condition: "good",
    location: "Sylhet",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Size: "M", Fabric: "Wool Blend", Color: "Camel" },
    views: 152,
  },
  {
    title: "Men's Formal Slim-Fit Blazer Charcoal",
    description:
      "Tailored presentation and wedding blazer worn twice. Breathable lining, fits chest 38–40 nicely.",
    price: 4200,
    categorySlug: "fashion",
    condition: "like-new",
    location: "Chattogram",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Size: "38R / Medium", Fit: "Slim", Color: "Charcoal" },
    views: 127,
  },
  {
    title: "Nike Revolution 6 Running Shoes (EU 41)",
    description:
      "Deep-cleaned and insole-replaced road runners with responsive foam midsole. Ready for morning jogs.",
    price: 3850,
    categorySlug: "fashion",
    condition: "refurbished",
    location: "Bashundhara R/A, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Size: "EU 41", Upper: "Mesh", Color: "Grey / White" },
    views: 168,
  },
  {
    title: "Polarized Classic Wayfarer Sunglasses",
    description:
      "UV400 polarized lenses with matte black acetate frame and hard zipper case. Brand new unworn.",
    price: 1100,
    categorySlug: "fashion",
    condition: "new",
    location: "Rajshahi",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { UVProtection: "UV400", Lens: "Polarized", Frame: "Matte Black" },
    views: 91,
  },
  {
    title: "Handmade Leather Bi-Fold Wallet Brown",
    description:
      "Minimalist stitched wallet holding 6 cards and flat BDT notes. Slight natural patina.",
    price: 950,
    categorySlug: "fashion",
    condition: "like-new",
    location: "Mohammadpur, Dhaka",
    seller: "seller2",
    status: "sold",
    isNegotiable: false,
    specifications: { Material: "Full-Grain Leather", CardSlots: "6", Color: "Dark Brown" },
    views: 104,
  },
  {
    title: "Vintage Casio Digital Watch A158WA",
    description:
      "Authentic stainless-steel retro Casio with LED backlight and crisp daily alarm. Fresh battery.",
    price: 1750,
    categorySlug: "fashion",
    condition: "used",
    location: "Khulna",
    seller: "seller1",
    status: "sold",
    isNegotiable: false,
    specifications: { Brand: "Casio", Strap: "Stainless Steel", WaterResist: "Splash" },
    views: 183,
  },
  {
    title: "Embroidered Eid Panjabi (Size XL)",
    description:
      "Off-white cotton panjabi with subtle collar embroidery, washed once.",
    price: 2200,
    categorySlug: "fashion",
    condition: "good",
    location: "Mirpur 11, Dhaka",
    seller: "seller2",
    status: "pending",
    isNegotiable: true,
    specifications: { Size: "XL", Fabric: "Egyptian Cotton", Color: "Ivory" },
    views: 10,
  },
  {
    title: "Unlabeled Replica Sneakers Box Missing",
    description:
      "Rejected due to missing authenticity details and unclear photos.",
    price: 1200,
    categorySlug: "fashion",
    condition: "fair",
    location: "Gazipur",
    seller: "seller2",
    status: "rejected",
    isNegotiable: true,
    specifications: { Size: "EU 42", ConditionNote: "No box" },
    views: 5,
  },

  // === Cycles & Sports (13: 10 approved, 2 pending, 1 sold, 0 rejected) ===
  {
    title: "Core Nio 100 Mountain Bike 26\"",
    description:
      "21-speed Shimano tourney MTB with front suspension and mechanical disc brakes. Serviced last month in Mirpur 10.",
    price: 14500,
    categorySlug: "cycles-sports",
    condition: "good",
    location: "Mirpur 10, Dhaka",
    seller: "seller2",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { WheelSize: "26\"", Gears: "21-Speed", Brakes: "Disc", Frame: "Steel" },
    views: 288,
  },
  {
    title: "Phoenix Hybrid Commuter Cycle 700C",
    description:
      "Fast city commuter with thin tires, rear mudguard, and comfortable gel seat cover. Great for office or campus rides.",
    price: 12800,
    categorySlug: "cycles-sports",
    condition: "used",
    location: "Dhanmondi, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { WheelSize: "700C", Frame: "Aluminum", Speeds: "7-Speed" },
    views: 174,
  },
  {
    title: "Veloce Legion 10 Alloy MTB 27.5\"",
    description:
      "Lightweight alloy frame MTB with hydraulic disc brakes and lockout fork. Under 300 km ridden.",
    price: 19500,
    categorySlug: "cycles-sports",
    condition: "like-new",
    location: "Uttara Sector 10, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Frame: "6061 Alloy", WheelSize: "27.5\"", Brakes: "Hydraulic Disc" },
    views: 236,
  },
  {
    title: "Yonex Astrox 88D Badminton Racket",
    description:
      "Authentic head-heavy attacking racket freshly strung with BG65 at 25 lbs. Includes full padded cover.",
    price: 4800,
    categorySlug: "cycles-sports",
    condition: "like-new",
    location: "Bashundhara R/A, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Brand: "Yonex", Weight: "4U (83g)", StringTension: "25 lbs" },
    views: 141,
  },
  {
    title: "Adjustable Dumbbell Set 20kg Rubber",
    description:
      "Home gym barbell/dumbbell combo kit with 4×2.5kg and 4×1.25kg plates, anti-slip handles, and steel spin locks.",
    price: 3900,
    categorySlug: "cycles-sports",
    condition: "used",
    location: "Chattogram",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { TotalWeight: "20 kg", Coating: "Rubber", RodConnector: "Included" },
    views: 189,
  },
  {
    title: "Giro Cycling Helmet Size M/L Matte Black",
    description:
      "Ventilated road/MTB helmet unused with original box, dial-fit adjuster, and removable sun visor.",
    price: 2600,
    categorySlug: "cycles-sports",
    condition: "new",
    location: "Banani, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Size: "M/L (55–61 cm)", Vents: "18", Color: "Matte Black" },
    views: 88,
  },
  {
    title: "SS Kashmir Willow Cricket Bat Full Size",
    description:
      "Knocked-in adult cricket bat with clean sweet spot, octopus grip, and toe guard fitted.",
    price: 3100,
    categorySlug: "cycles-sports",
    condition: "good",
    location: "Sylhet",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Willow: "Kashmir", Handle: "Short Handle", Weight: "1.18 kg" },
    views: 117,
  },
  {
    title: "Foldable Home Treadmill Manual Incline",
    description:
      "Serviced walking/jogging treadmill with lubricated belt, LCD calorie display, and vertical folding lock for small flats.",
    price: 21000,
    categorySlug: "cycles-sports",
    condition: "refurbished",
    location: "Gulshan 1, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { MaxUserWeight: "100 kg", Foldable: "Yes", Motor: "1.75 HP" },
    views: 162,
  },
  {
    title: "Decathlon Yoga Mat 8mm Non-Slip",
    description:
      "High-density cushioned mat used indoors twice, includes carrying strap.",
    price: 1200,
    categorySlug: "cycles-sports",
    condition: "like-new",
    location: "Rajshahi",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Thickness: "8 mm", Size: "180×60 cm", Color: "Teal" },
    views: 93,
  },
  {
    title: "Stainless Steel Pull-Up Bar Doorway",
    description:
      "No-screw adjustable doorway bar with foam hand grips and rubber end pads. Fits frames 65–95 cm.",
    price: 1450,
    categorySlug: "cycles-sports",
    condition: "good",
    location: "Khulna",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Material: "Steel", Range: "65–95 cm", MaxLoad: "110 kg" },
    views: 105,
  },
  {
    title: "Adidas Finale Match Football Size 5",
    description:
      "Thermally bonded grass/turf match ball holding air firmly. Slight scuffing on panels.",
    price: 2300,
    categorySlug: "cycles-sports",
    condition: "used",
    location: "Mohammadpur, Dhaka",
    seller: "seller2",
    status: "sold",
    isNegotiable: false,
    specifications: { Size: "5", Surface: "Turf / Grass" },
    views: 134,
  },
  {
    title: "Heavy-Duty Bike U-Lock with Cable",
    description:
      "Sealed hardened steel U-lock plus 4ft braided cable and two keys.",
    price: 1100,
    categorySlug: "cycles-sports",
    condition: "new",
    location: "Mirpur 14, Dhaka",
    seller: "seller2",
    status: "pending",
    isNegotiable: false,
    specifications: { Shackle: "14mm Steel", Keys: "2", CableLength: "120 cm" },
    views: 9,
  },
  {
    title: "Bicycle Front & Rear USB Light Set",
    description:
      "Bright rechargeable LED headlight and blinking red taillight with silicone straps.",
    price: 650,
    categorySlug: "cycles-sports",
    condition: "like-new",
    location: "Narayanganj",
    seller: "seller2",
    status: "pending",
    isNegotiable: false,
    specifications: { Charging: "Micro-USB", Modes: "4", Waterproof: "IPX4" },
    views: 6,
  },

  // === Home Appliances (13: 10 approved, 1 pending, 1 sold, 1 rejected) ===
  {
    title: "Sharp 25L Solo Microwave Oven",
    description:
      "Clean stainless interior microwave oven with digital timer, defrost mode, and intact glass turntable.",
    price: 9800,
    categorySlug: "home-appliances",
    condition: "good",
    location: "Dhanmondi, Dhaka",
    seller: "seller2",
    status: "approved",
    isFeatured: true,
    isNegotiable: true,
    specifications: { Capacity: "25L", Power: "900W", Control: "Digital Touch" },
    views: 221,
  },
  {
    title: "Philips Air Fryer HD9200 4.1L",
    description:
      "Low-oil Rapid Air fryer with removable dishwasher-safe basket. Used roughly 10 times, spotless inside.",
    price: 10500,
    categorySlug: "home-appliances",
    condition: "like-new",
    location: "Gulshan 2, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Capacity: "4.1L", Power: "1400W", Brand: "Philips" },
    views: 263,
  },
  {
    title: "Miyako 1.8L Stainless Electric Kettle",
    description:
      "Box-packed fast-boil kettle with auto shut-off and boil-dry protection. Ideal for bachelor flats and dorms.",
    price: 1150,
    categorySlug: "home-appliances",
    condition: "new",
    location: "Mirpur 10, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Capacity: "1.8L", Power: "1500W", Body: "Stainless Steel" },
    views: 151,
  },
  {
    title: "Vision 750W Mixer Grinder 3 Jars",
    description:
      "Strong copper-motor spice grinder and blender set with liquidizing, dry grinding, and chutney jars.",
    price: 3400,
    categorySlug: "home-appliances",
    condition: "used",
    location: "Chattogram",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Motor: "750W", Jars: "3 Stainless", Speeds: "3 + Pulse" },
    views: 136,
  },
  {
    title: "Xiaomi Smart Air Purifier 4 Compact",
    description:
      "App-controlled HEPA air purifier ideal for Dhaka bedrooms during dusty winter months. Filter has 75% life left.",
    price: 13200,
    categorySlug: "home-appliances",
    condition: "like-new",
    location: "Banani, Dhaka",
    seller: "seller1",
    status: "approved",
    isNegotiable: true,
    specifications: { Coverage: "27 m²", Filter: "True HEPA (75%)", SmartApp: "Mi Home" },
    views: 247,
  },
  {
    title: "Walton 1.8L Automatic Rice Cooker",
    description:
      "Dependable inner pot cooker with steamer tray and keep-warm mode. Minor outer mark, cooks evenly.",
    price: 2150,
    categorySlug: "home-appliances",
    condition: "good",
    location: "Sylhet",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Capacity: "1.8L", Power: "700W", SteamerTray: "Yes" },
    views: 124,
  },
  {
    title: "Gree 1500W Ceramic Room Heater",
    description:
      "Serviced oscillating ceramic space heater with thermostat dial and tip-over auto cutoff. Great for cold mornings.",
    price: 3800,
    categorySlug: "home-appliances",
    condition: "refurbished",
    location: "Uttara Sector 6, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Power: "1500W", Oscillation: "Yes", Safety: "Tip-Over Cutoff" },
    views: 179,
  },
  {
    title: "Bajaj 1200mm High-Speed Ceiling Fan",
    description:
      "Pure copper-winding ivory ceiling fan tested silent, regulator not included.",
    price: 2450,
    categorySlug: "home-appliances",
    condition: "used",
    location: "Rajshahi",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Sweep: "48 in / 1200mm", Blades: "3", Color: "Ivory" },
    views: 110,
  },
  {
    title: "Panasonic Steam Iron 1800W",
    description:
      "Ceramic soleplate steam iron with vertical burst and anti-drip valve. Barely used.",
    price: 2200,
    categorySlug: "home-appliances",
    condition: "like-new",
    location: "Bashundhara R/A, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: false,
    specifications: { Power: "1800W", Soleplate: "Ceramic", Tank: "220 ml" },
    views: 97,
  },
  {
    title: "Singer 2-Burner Tempered Glass Gas Stove",
    description:
      "Auto-ignition LPG tabletop stove with heavy brass burners and easy-wipe glass surface.",
    price: 4900,
    categorySlug: "home-appliances",
    condition: "good",
    location: "Mohammadpur, Dhaka",
    seller: "seller2",
    status: "approved",
    isNegotiable: true,
    specifications: { Burners: "2 Brass", Fuel: "LPG", Top: "Tempered Glass" },
    views: 145,
  },
  {
    title: "Black+Decker Handheld Vacuum Cleaner",
    description:
      "Rechargeable cordless dustbuster for car seats, sofa corners, and keyboards. New washable filter installed.",
    price: 4200,
    categorySlug: "home-appliances",
    condition: "refurbished",
    location: "Khulna",
    seller: "seller1",
    status: "sold",
    isNegotiable: false,
    specifications: { Power: "12V Lithium", Dustbowl: "500 ml", Cordless: "Yes" },
    views: 158,
  },
  {
    title: "Mini Portable USB Desk Fan Rechargeable",
    description:
      "Compact 3-speed desk fan holding ~2.5 hours charge. Minor scuff on grill.",
    price: 750,
    categorySlug: "home-appliances",
    condition: "fair",
    location: "Mirpur 2, Dhaka",
    seller: "seller2",
    status: "pending",
    isNegotiable: false,
    specifications: { Battery: "2000 mAh", Speeds: "3", Charging: "USB-C" },
    views: 8,
  },
  {
    title: "Damaged Kettle Exposed Cord",
    description:
      "Unsafe electric appliance rejected during admin safety moderation.",
    price: 300,
    categorySlug: "home-appliances",
    condition: "fair",
    location: "Gazipur",
    seller: "seller2",
    status: "rejected",
    isNegotiable: false,
    specifications: { SafetyNote: "Cord insulation damaged" },
    views: 2,
  },
];

async function resolveSellers(): Promise<Record<SellerKey, Types.ObjectId>> {
  const [preferred1, preferred2] = await Promise.all([
    User.findOne({ email: "rafiq.seller@bodlo.app" }).select("_id").lean(),
    User.findOne({ email: "nusrat.seller@bodlo.app" }).select("_id").lean(),
  ]);

  if (preferred1 && preferred2) {
    return { seller1: preferred1._id, seller2: preferred2._id };
  }

  const fallbackSellers = await User.find({
    role: "seller",
    sellerStatus: "approved",
    isBanned: { $ne: true },
  })
    .select("_id")
    .limit(2)
    .lean();

  if (fallbackSellers.length === 0) {
    throw new Error(
      "No approved seller accounts found. Run your base seed or approve at least one seller first."
    );
  }

  return {
    seller1: preferred1?._id ?? fallbackSellers[0]._id,
    seller2:
      preferred2?._id ?? fallbackSellers[1]?._id ?? fallbackSellers[0]._id,
  };
}

async function seedMoreListings() {
  const dryRun = process.argv.includes("--dry-run");
  console.log(
    dryRun
      ? "Running in --dry-run mode (no database writes)..."
      : "Connecting to MongoDB for non-destructive listing seed..."
  );

  await connectDB();

  const slugs = Object.keys(UNSPLASH_QUERIES) as CategorySlug[];
  const [categories, sellers] = await Promise.all([
    Category.find({ slug: { $in: slugs } })
      .select("_id name slug")
      .lean(),
    resolveSellers(),
  ]);

  const categoryMap = new Map<string, { id: Types.ObjectId; slug: string }>();
  for (const cat of categories) {
    if (cat.slug) {
      categoryMap.set(cat.slug, { id: cat._id, slug: cat.slug });
    }
  }

  const missingSlugs = slugs.filter((s) => !categoryMap.has(s));
  if (missingSlugs.length > 0) {
    throw new Error(
      `Missing categories in DB: ${missingSlugs.join(", ")}. Make sure base categories exist before running this script.`
    );
  }

  const unsplashKey = process.env.UNSPLASH_ACCESS_KEY?.trim();
  const unsplashPools = unsplashKey
    ? await fetchUnsplashPools(unsplashKey)
    : {};

  if (!unsplashKey) {
    console.log(
      "UNSPLASH_ACCESS_KEY not set — using verified seed.ts Unsplash URLs (zero 404s)."
    );
  }

  const existingDocs = await Listing.find({
    sellerId: { $in: [sellers.seller1, sellers.seller2] },
    title: { $in: EXTRA_LISTINGS.map((item) => item.title) },
  })
    .select("title sellerId")
    .lean();

  const existingKeys = new Set(
    existingDocs.map((doc) => `${doc.sellerId.toString()}::${doc.title}`)
  );

  const categoryCounters = new Map<CategorySlug, number>();
  const nowMs = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;

  const docsToInsert = EXTRA_LISTINGS.flatMap((item, index) => {
    const sellerId = sellers[item.seller];
    const dedupeKey = `${sellerId.toString()}::${item.title}`;
    if (existingKeys.has(dedupeKey)) {
      return [];
    }

    const cat = categoryMap.get(item.categorySlug)!;
    const catIdx = categoryCounters.get(item.categorySlug) ?? 0;
    categoryCounters.set(item.categorySlug, catIdx + 1);

    const apiPool = unsplashPools[item.categorySlug];
    const imageUrl =
      apiPool && apiPool.length > 0
        ? apiPool[catIdx % apiPool.length]
        : getVerifiedFallbackImage(item);

    // Stagger timestamps over the last ~75 days for realistic monthly analytics charts
    const daysAgo = (index * 11) % 75;
    const createdAt = new Date(nowMs - daysAgo * DAY_MS - (index % 12) * 3600_000);

    return [
      {
        title: item.title,
        description: item.description,
        price: item.price,
        currency: "BDT",
        categoryId: cat.id,
        categorySlug: cat.slug,
        condition: item.condition,
        location: item.location,
        sellerId,
        status: item.status,
        isFeatured: Boolean(item.isFeatured),
        isNegotiable: item.isNegotiable,
        specifications: item.specifications,
        views: item.views,
        images: [imageUrl],
        createdAt,
        updatedAt: createdAt,
      },
    ];
  });

  console.log(
    `Prepared ${docsToInsert.length} new listings (${EXTRA_LISTINGS.length - docsToInsert.length} already existed and will be skipped).`
  );

  if (dryRun) {
    const byStatus: Record<string, number> = {};
    const byCategory: Record<string, number> = {};
    for (const doc of docsToInsert) {
      byStatus[doc.status] = (byStatus[doc.status] ?? 0) + 1;
      byCategory[doc.categorySlug] = (byCategory[doc.categorySlug] ?? 0) + 1;
    }
    console.log("By status:", byStatus);
    console.log("By category:", byCategory);
    return;
  }

  if (docsToInsert.length > 0) {
    await Listing.insertMany(docsToInsert, { ordered: false });
  }

  const [totalListings, statusBreakdown] = await Promise.all([
    Listing.countDocuments({}),
    Listing.aggregate<{ _id: string; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);

  console.log(`Done! Total listings now in database: ${totalListings}`);
  console.log("Status breakdown:", statusBreakdown);
}

seedMoreListings()
  .catch((err) => {
    console.error("[seedMoreListings] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
