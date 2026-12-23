import { Resend } from "resend";
import { env } from "../config/env.js";

let resendClient: Resend | null = null;

function getResendClient(): Resend | null {
  if (!env.resend.apiKey) {
    return null;
  }
  if (!resendClient) {
    resendClient = new Resend(env.resend.apiKey);
  }
  return resendClient;
}

function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeHeader(value: string): string {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

function formatBDT(amount: number): string {
  return `৳${Number(amount || 0).toLocaleString("en-BD")}`;
}

function buildClientUrl(path: string): string {
  const baseUrl = (env.clientUrl || "").replace(/\/+$/, "");
  const safePath =
    path.startsWith("/") && !path.startsWith("//") ? path : "/";
  return `${baseUrl}${safePath}`;
}

function wrapBodloEmailTemplate(title: string, bodyHtml: string): string {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
      <div style="background: #111827; color: #ffffff; padding: 20px 24px;">
        <h1 style="margin: 0; font-size: 20px; letter-spacing: 0.4px;">Bodlo Marketplace</h1>
      </div>
      <div style="padding: 24px; color: #1f2937; line-height: 1.6;">
        <h2 style="margin-top: 0; font-size: 18px; color: #111827;">${escapeHtml(title)}</h2>
        ${bodyHtml}
      </div>
      <div style="background: #f9fafb; padding: 16px 24px; font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb;">
        You received this email from <strong>Bodlo</strong> — your community marketplace for pre-owned goods.
      </div>
    </div>
  `;
}

export async function sendBodloEmail(params: {
  to: string;
  subject: string;
  title: string;
  bodyHtml: string;
}): Promise<void> {
  const resend = getResendClient();
  const safeSubject = sanitizeHeader(params.subject);

  if (!resend) {
    console.warn(
      `[Bodlo Email] RESEND_API_KEY not configured; skipped sending "${safeSubject}" to ${params.to}`
    );
    return;
  }

  try {
    await resend.emails.send({
      from: env.resend.emailFrom,
      to: params.to,
      subject: safeSubject,
      html: wrapBodloEmailTemplate(params.title, params.bodyHtml),
    });
  } catch (error) {
    console.error("[Bodlo Email] Failed to send email:", error);
  }
}

export async function sendSellerApplicationDecisionEmail(params: {
  to: string;
  name: string;
  businessName: string;
  status: "approved" | "rejected";
  reason?: string;
}): Promise<void> {
  const isApproved = params.status === "approved";
  const safeName = escapeHtml(params.name);
  const safeBusinessName = escapeHtml(params.businessName);
  const safeReason = params.reason ? escapeHtml(params.reason) : "";
  const sellerDashboardUrl = escapeHtml(buildClientUrl("/dashboard/seller"));

  const subject = isApproved
    ? "Your Bodlo Seller Application is Approved!"
    : "Update on Your Bodlo Seller Application";

  const title = isApproved
    ? "Welcome to Bodlo as an Approved Seller"
    : "Seller Application Update";

  const bodyHtml = isApproved
    ? `
      <p>Hi ${safeName},</p>
      <p>Great news! Your seller application for <strong>${safeBusinessName}</strong> has been <strong>approved</strong>.</p>
      <p>You can now create listings, manage orders, and connect with buyers on Bodlo.</p>
      <p><a href="${sellerDashboardUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">Open Seller Dashboard</a></p>
    `
    : `
      <p>Hi ${safeName},</p>
      <p>Thank you for applying to sell on Bodlo with <strong>${safeBusinessName}</strong>. Unfortunately, your application was <strong>rejected</strong> at this time.</p>
      ${safeReason ? `<p><strong>Reason:</strong> ${safeReason}</p>` : ""}
      <p>You can update your details and re-apply whenever you're ready.</p>
    `;

  await sendBodloEmail({ to: params.to, subject, title, bodyHtml });
}

export async function sendListingModerationEmail(params: {
  to: string;
  sellerName: string;
  listingTitle: string;
  listingId: string;
  action: "approved" | "rejected" | "featured" | "removed";
  reason?: string;
}): Promise<void> {
  const safeSellerName = escapeHtml(params.sellerName);
  const safeListingTitle = escapeHtml(params.listingTitle);
  const safeReason = params.reason ? escapeHtml(params.reason) : "";
  const listingUrl = escapeHtml(
    buildClientUrl(`/listings/${encodeURIComponent(params.listingId)}`)
  );

  const subjects: Record<typeof params.action, string> = {
    approved: `Your Bodlo listing "${params.listingTitle}" is live!`,
    rejected: `Action needed: Your Bodlo listing "${params.listingTitle}" was rejected`,
    featured: `Your Bodlo listing "${params.listingTitle}" is now Featured!`,
    removed: `Your Bodlo listing "${params.listingTitle}" was removed`,
  };

  const bodies: Record<typeof params.action, string> = {
    approved: `
      <p>Hi ${safeSellerName},</p>
      <p>Your listing <strong>${safeListingTitle}</strong> has been <strong>approved</strong> and is now visible to buyers on Bodlo.</p>
      <p><a href="${listingUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Listing</a></p>
    `,
    rejected: `
      <p>Hi ${safeSellerName},</p>
      <p>Your listing <strong>${safeListingTitle}</strong> was <strong>rejected</strong> during review.</p>
      ${safeReason ? `<p><strong>Reason:</strong> ${safeReason}</p>` : ""}
      <p>Please edit your listing to meet Bodlo marketplace guidelines and resubmit.</p>
    `,
    featured: `
      <p>Hi ${safeSellerName},</p>
      <p>Congratulations! Your listing <strong>${safeListingTitle}</strong> has been marked as <strong>Featured</strong> on Bodlo.</p>
      <p><a href="${listingUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Featured Listing</a></p>
    `,
    removed: `
      <p>Hi ${safeSellerName},</p>
      <p>Your listing <strong>${safeListingTitle}</strong> has been <strong>removed</strong> by a Bodlo administrator.</p>
      ${safeReason ? `<p><strong>Reason:</strong> ${safeReason}</p>` : ""}
    `,
  };

  await sendBodloEmail({
    to: params.to,
    subject: subjects[params.action],
    title: `Listing ${params.action.charAt(0).toUpperCase() + params.action.slice(1)}`,
    bodyHtml: bodies[params.action],
  });
}

export async function sendPriceDropEmail(params: {
  to: string;
  userName: string;
  listingTitle: string;
  listingId: string;
  oldPrice: number;
  newPrice: number;
}): Promise<void> {
  const safeUserName = escapeHtml(params.userName);
  const safeListingTitle = escapeHtml(params.listingTitle);
  const savings = Math.max(0, params.oldPrice - params.newPrice);
  const listingUrl = escapeHtml(
    buildClientUrl(`/listings/${encodeURIComponent(params.listingId)}`)
  );

  await sendBodloEmail({
    to: params.to,
    subject: `Price Drop Alert on Bodlo: "${params.listingTitle}"`,
    title: "A Wishlisted Item Just Dropped in Price!",
    bodyHtml: `
      <p>Hi ${safeUserName},</p>
      <p><strong>${safeListingTitle}</strong> from your Bodlo wishlist just dropped in price!</p>
      <p>
        <span style="text-decoration: line-through; color: #6b7280;">${formatBDT(params.oldPrice)}</span>
        &nbsp;&rarr;&nbsp;
        <strong style="color: #059669; font-size: 18px;">${formatBDT(params.newPrice)}</strong>
        <span style="color: #059669;">(Save ${formatBDT(savings)})</span>
      </p>
      <p><a href="${listingUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Item on Bodlo</a></p>
    `,
  });
}

export async function sendOrderPaymentConfirmationEmails(params: {
  buyer: { name: string; email: string };
  seller: { name: string; email: string };
  orderId: string;
  listingTitle: string;
  amount: number;
  transactionId: string;
  shippingAddress: string;
}): Promise<void> {
  const safeBuyerName = escapeHtml(params.buyer.name);
  const safeSellerName = escapeHtml(params.seller.name);
  const safeListingTitle = escapeHtml(params.listingTitle);
  const safeOrderId = escapeHtml(params.orderId);
  const safeTransactionId = escapeHtml(params.transactionId);
  const safeShippingAddress = escapeHtml(params.shippingAddress);
  const formattedAmount = formatBDT(params.amount);

  const buyerOrderUrl = escapeHtml(
    buildClientUrl(`/dashboard/user/orders/${encodeURIComponent(params.orderId)}`)
  );
  const sellerOrdersUrl = escapeHtml(buildClientUrl("/dashboard/seller/orders"));

  await Promise.allSettled([
    sendBodloEmail({
      to: params.buyer.email,
      subject: `Bodlo Order Confirmed: "${params.listingTitle}"`,
      title: "Payment Received & Order Confirmed",
      bodyHtml: `
        <p>Hi ${safeBuyerName},</p>
        <p>Thank you for your purchase on <strong>Bodlo</strong>! Your payment has been verified and your order is confirmed.</p>
        <ul>
          <li><strong>Item:</strong> ${safeListingTitle}</li>
          <li><strong>Amount Paid:</strong> ${formattedAmount}</li>
          <li><strong>Order ID:</strong> ${safeOrderId}</li>
          <li><strong>Transaction ID:</strong> ${safeTransactionId}</li>
          <li><strong>Shipping Address:</strong> ${safeShippingAddress}</li>
        </ul>
        <p><a href="${buyerOrderUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">Track Your Order</a></p>
      `,
    }),
    sendBodloEmail({
      to: params.seller.email,
      subject: `New Paid Order on Bodlo: "${params.listingTitle}"`,
      title: "You Made a Sale on Bodlo!",
      bodyHtml: `
        <p>Hi ${safeSellerName},</p>
        <p>Great news! <strong>${safeBuyerName}</strong> has purchased your listing <strong>${safeListingTitle}</strong>.</p>
        <ul>
          <li><strong>Sale Amount:</strong> ${formattedAmount}</li>
          <li><strong>Order ID:</strong> ${safeOrderId}</li>
          <li><strong>Transaction ID:</strong> ${safeTransactionId}</li>
          <li><strong>Ship To:</strong> ${safeShippingAddress}</li>
        </ul>
        <p>Please prepare the item for shipment and mark it as shipped in your Seller Dashboard.</p>
        <p><a href="${sellerOrdersUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">Manage Order</a></p>
      `,
    }),
  ]);
}

export async function sendOrderStatusUpdateEmail(params: {
  to: string;
  recipientName: string;
  orderId: string;
  listingTitle: string;
  status: "shipped" | "delivered" | "cancelled" | "refunded";
  reason?: string;
  dashboardPath?: string;
}): Promise<void> {
  const safeRecipientName = escapeHtml(params.recipientName);
  const safeOrderId = escapeHtml(params.orderId);
  const safeListingTitle = escapeHtml(params.listingTitle);
  const safeReason = params.reason ? escapeHtml(params.reason) : "";

  const defaultPath =
    params.status === "delivered"
      ? "/dashboard/seller/orders"
      : params.status === "shipped"
        ? `/dashboard/user/orders/${encodeURIComponent(params.orderId)}`
        : "/dashboard/user/orders";

  const orderUrl = escapeHtml(
    buildClientUrl(params.dashboardPath ?? defaultPath)
  );

  const statusLabels: Record<typeof params.status, string> = {
    shipped: "Your Bodlo order has shipped!",
    delivered: "Your Bodlo order was marked delivered",
    cancelled: "Your Bodlo order has been cancelled",
    refunded: "Your Bodlo order has been refunded",
  };

  await sendBodloEmail({
    to: params.to,
    subject: `${statusLabels[params.status]} — "${params.listingTitle}"`,
    title: `Order ${params.status.charAt(0).toUpperCase() + params.status.slice(1)}`,
    bodyHtml: `
      <p>Hi ${safeRecipientName},</p>
      <p>Your order (<code>${safeOrderId}</code>) for <strong>${safeListingTitle}</strong> is now marked as <strong>${params.status}</strong>.</p>
      ${safeReason ? `<p><strong>Note:</strong> ${safeReason}</p>` : ""}
      <p><a href="${orderUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Order Details</a></p>
    `,
  });
}
