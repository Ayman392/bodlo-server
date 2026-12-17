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
