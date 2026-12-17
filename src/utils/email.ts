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

function wrapBodloEmailTemplate(title: string, bodyHtml: string): string {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
      <div style="background: #111827; color: #ffffff; padding: 20px 24px;">
        <h1 style="margin: 0; font-size: 20px; letter-spacing: 0.4px;">Bodlo Marketplace</h1>
      </div>
      <div style="padding: 24px; color: #1f2937; line-height: 1.6;">
        <h2 style="margin-top: 0; font-size: 18px; color: #111827;">${title}</h2>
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
  if (!resend) {
    console.warn(
      `[Bodlo Email] RESEND_API_KEY not configured; skipped sending "${params.subject}" to ${params.to}`
    );
    return;
  }

  try {
    await resend.emails.send({
      from: env.resend.emailFrom,
      to: params.to,
      subject: params.subject,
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
  const subject = isApproved
    ? "Your Bodlo Seller Application is Approved!"
    : "Update on Your Bodlo Seller Application";

  const title = isApproved
    ? "Welcome to Bodlo as an Approved Seller"
    : "Seller Application Update";

  const bodyHtml = isApproved
    ? `
      <p>Hi ${params.name},</p>
      <p>Great news! Your seller application for <strong>${params.businessName}</strong> has been <strong>approved</strong>.</p>
      <p>You can now create listings, manage orders, and connect with buyers on Bodlo.</p>
      <p><a href="${env.clientUrl}/dashboard" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">Open Seller Dashboard</a></p>
    `
    : `
      <p>Hi ${params.name},</p>
      <p>Thank you for applying to sell on Bodlo with <strong>${params.businessName}</strong>. Unfortunately, your application was <strong>rejected</strong> at this time.</p>
      ${params.reason ? `<p><strong>Reason:</strong> ${params.reason}</p>` : ""}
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
  const subjects: Record<typeof params.action, string> = {
    approved: `Your Bodlo listing "${params.listingTitle}" is live!`,
    rejected: `Action needed: Your Bodlo listing "${params.listingTitle}" was rejected`,
    featured: `Your Bodlo listing "${params.listingTitle}" is now Featured!`,
    removed: `Your Bodlo listing "${params.listingTitle}" was removed`,
  };

  const bodies: Record<typeof params.action, string> = {
    approved: `
      <p>Hi ${params.sellerName},</p>
      <p>Your listing <strong>${params.listingTitle}</strong> has been <strong>approved</strong> and is now visible to buyers on Bodlo.</p>
      <p><a href="${env.clientUrl}/listings/${params.listingId}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Listing</a></p>
    `,
    rejected: `
      <p>Hi ${params.sellerName},</p>
      <p>Your listing <strong>${params.listingTitle}</strong> was <strong>rejected</strong> during review.</p>
      ${params.reason ? `<p><strong>Reason:</strong> ${params.reason}</p>` : ""}
      <p>Please edit your listing to meet Bodlo marketplace guidelines and resubmit.</p>
    `,
    featured: `
      <p>Hi ${params.sellerName},</p>
      <p>Congratulations! Your listing <strong>${params.listingTitle}</strong> has been marked as <strong>Featured</strong> on Bodlo.</p>
      <p><a href="${env.clientUrl}/listings/${params.listingId}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Featured Listing</a></p>
    `,
    removed: `
      <p>Hi ${params.sellerName},</p>
      <p>Your listing <strong>${params.listingTitle}</strong> has been <strong>removed</strong> by a Bodlo administrator.</p>
      ${params.reason ? `<p><strong>Reason:</strong> ${params.reason}</p>` : ""}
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
  const savings = (params.oldPrice - params.newPrice).toFixed(2);
  await sendBodloEmail({
    to: params.to,
    subject: `Price Drop Alert on Bodlo: "${params.listingTitle}"`,
    title: "A Wishlisted Item Just Dropped in Price!",
    bodyHtml: `
      <p>Hi ${params.userName},</p>
      <p><strong>${params.listingTitle}</strong> from your Bodlo wishlist just dropped in price!</p>
      <p>
        <span style="text-decoration: line-through; color: #6b7280;">$${params.oldPrice.toFixed(2)}</span>
        &nbsp;&rarr;&nbsp;
        <strong style="color: #059669; font-size: 18px;">$${params.newPrice.toFixed(2)}</strong>
        <span style="color: #059669;">(Save $${savings})</span>
      </p>
      <p><a href="${env.clientUrl}/listings/${params.listingId}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Item on Bodlo</a></p>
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
  await Promise.allSettled([
    sendBodloEmail({
      to: params.buyer.email,
      subject: `Bodlo Order Confirmed: "${params.listingTitle}"`,
      title: "Payment Received & Order Confirmed",
      bodyHtml: `
        <p>Hi ${params.buyer.name},</p>
        <p>Thank you for your purchase on <strong>Bodlo</strong>! Your payment has been verified and your order is confirmed.</p>
        <ul>
          <li><strong>Item:</strong> ${params.listingTitle}</li>
          <li><strong>Amount Paid:</strong> $${params.amount.toFixed(2)}</li>
          <li><strong>Order ID:</strong> ${params.orderId}</li>
          <li><strong>Transaction ID:</strong> ${params.transactionId}</li>
          <li><strong>Shipping Address:</strong> ${params.shippingAddress}</li>
        </ul>
        <p><a href="${env.clientUrl}/dashboard" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">Track Your Order</a></p>
      `,
    }),
    sendBodloEmail({
      to: params.seller.email,
      subject: `New Paid Order on Bodlo: "${params.listingTitle}"`,
      title: "You Made a Sale on Bodlo!",
      bodyHtml: `
        <p>Hi ${params.seller.name},</p>
        <p>Great news! <strong>${params.buyer.name}</strong> has purchased your listing <strong>${params.listingTitle}</strong>.</p>
        <ul>
          <li><strong>Sale Amount:</strong> $${params.amount.toFixed(2)}</li>
          <li><strong>Order ID:</strong> ${params.orderId}</li>
          <li><strong>Transaction ID:</strong> ${params.transactionId}</li>
          <li><strong>Ship To:</strong> ${params.shippingAddress}</li>
        </ul>
        <p>Please prepare the item for shipment and mark it as shipped in your Seller Dashboard.</p>
        <p><a href="${env.clientUrl}/dashboard" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">Manage Order</a></p>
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
}): Promise<void> {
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
      <p>Hi ${params.recipientName},</p>
      <p>Your order (<code>${params.orderId}</code>) for <strong>${params.listingTitle}</strong> is now marked as <strong>${params.status}</strong>.</p>
      ${params.reason ? `<p><strong>Note:</strong> ${params.reason}</p>` : ""}
      <p><a href="${env.clientUrl}/dashboard" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;">View Order Details</a></p>
    `,
  });
}
