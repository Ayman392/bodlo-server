import { Resend } from "resend";
import { env } from "../config/env.js";

let resendClient: Resend | null = null;

function isConfiguredApiKey(key: string): boolean {
  return Boolean(key && !key.includes("your_resend_api_key"));
}

function getResend(): Resend | null {
  if (!isConfiguredApiKey(env.resend.apiKey)) {
    return null;
  }
  if (!resendClient) {
    resendClient = new Resend(env.resend.apiKey);
  }
  return resendClient;
}

function formatBDT(amount: number): string {
  return `৳${Number(amount || 0).toLocaleString("en-BD")}`;
}

const DEFAULT_FROM = "Bodlo Marketplace <onboarding@resend.dev>";

function wrapBodloEmail(title: string, bodyHtml: string): string {
  return `
    <div style="font-family: Inter, Arial, sans-serif; background:#f4f8f5; padding:24px; color:#11241c;">
      <div style="max-width:560px; margin:0 auto; background:#fbfdfb; border:1px solid #d5e5dc; border-radius:14px; overflow:hidden;">
        <div style="background:#1b7a53; color:#ffffff; padding:18px 24px;">
          <h1 style="margin:0; font-size:20px; letter-spacing:-0.02em;">Bodlo</h1>
          <p style="margin:4px 0 0; font-size:12px; opacity:0.9;">Community Marketplace for Pre-Owned Goods</p>
        </div>
        <div style="padding:24px;">
          <h2 style="margin:0 0 12px; font-size:18px; color:#11241c;">${title}</h2>
          <div style="font-size:14px; line-height:1.6; color:#32463d;">${bodyHtml}</div>
        </div>
        <div style="padding:14px 24px; font-size:12px; color:#5a7066; border-top:1px solid #e3eee7;">
          This is an automated message from Bodlo Marketplace.
        </div>
      </div>
    </div>
  `;
}

async function sendSafeEmail(params: {
  to: string;
  subject: string;
  title: string;
  bodyHtml: string;
}): Promise<boolean> {
  const client = getResend();
  if (!client) {
    console.warn(
      `[Bodlo Email] RESEND_API_KEY not configured; skipped "${params.subject}" to ${params.to}.`
    );
    return false;
  }

  try {
    await client.emails.send({
      from: env.resend.emailFrom || DEFAULT_FROM,
      to: params.to,
      subject: params.subject,
      html: wrapBodloEmail(params.title, params.bodyHtml),
    });
    return true;
  } catch (error) {
    console.error(
      `[Bodlo Email] Failed to send "${params.subject}" to ${params.to}:`,
      error
    );
    return false;
  }
}

export async function sendSellerStatusEmail(
  to: string,
  name: string,
  status: "approved" | "rejected",
  adminNote?: string
): Promise<boolean> {
  const isApproved = status === "approved";
  const subject = isApproved
    ? "Your Bodlo Seller Application is Approved!"
    : "Update on Your Bodlo Seller Application";
  const title = isApproved
    ? "Welcome to Bodlo Sellers"
    : "Seller Application Not Approved";

  const bodyHtml = isApproved
    ? `
      <p>Hi ${name},</p>
      <p>Great news — your seller application has been <strong>approved</strong> by the Bodlo admin team.</p>
      <p>You can now sign in to your Seller Dashboard, create pre-owned listings, and connect with verified buyers across Bangladesh.</p>
    `
    : `
      <p>Hi ${name},</p>
      <p>Thank you for applying to sell on Bodlo. Unfortunately, your seller application was <strong>rejected</strong> at this time.</p>
      ${adminNote ? `<p><strong>Admin note:</strong> ${adminNote}</p>` : ""}
      <p>You may update your details and resubmit your application from your User Dashboard.</p>
    `;

  return sendSafeEmail({ to, subject, title, bodyHtml });
}

export async function sendOrderConfirmationEmail(
  to: string,
  name: string,
  orderDetails: {
    receiptNumber: string;
    listingTitle: string;
    amount: number;
    transactionId: string;
  }
): Promise<boolean> {
  return sendSafeEmail({
    to,
    subject: `Payment Confirmed — ${orderDetails.receiptNumber} | Bodlo`,
    title: "Your Payment is Confirmed",
    bodyHtml: `
      <p>Hi ${name},</p>
      <p>Your payment on Bodlo has been verified successfully.</p>
      <ul style="padding-left:18px; margin:12px 0;">
        <li><strong>Item:</strong> ${orderDetails.listingTitle}</li>
        <li><strong>Amount Paid:</strong> ${formatBDT(orderDetails.amount)} BDT</li>
        <li><strong>Receipt Number:</strong> ${orderDetails.receiptNumber}</li>
        <li><strong>Transaction ID:</strong> ${orderDetails.transactionId}</li>
      </ul>
      <p>The seller has been notified to prepare your shipment. Track your order anytime in your Bodlo dashboard.</p>
    `,
  });
}

export async function sendNewSaleEmail(
  to: string,
  sellerName: string,
  saleDetails: {
    listingTitle: string;
    amount: number;
    buyerName: string;
  }
): Promise<boolean> {
  return sendSafeEmail({
    to,
    subject: `Item Sold: ${saleDetails.listingTitle} | Bodlo`,
    title: "You Made a Sale on Bodlo!",
    bodyHtml: `
      <p>Hi ${sellerName},</p>
      <p>Congratulations! <strong>${saleDetails.buyerName}</strong> just completed payment for your listing.</p>
      <ul style="padding-left:18px; margin:12px 0;">
        <li><strong>Item:</strong> ${saleDetails.listingTitle}</li>
        <li><strong>Sale Amount:</strong> ${formatBDT(saleDetails.amount)} BDT</li>
        <li><strong>Buyer:</strong> ${saleDetails.buyerName}</li>
      </ul>
      <p>Please open your Seller Dashboard to coordinate shipping and mark the order as shipped once dispatched.</p>
    `,
  });
}
