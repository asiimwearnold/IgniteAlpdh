import "server-only";
import twilio from "twilio";

export async function sendApprovalWhatsApp(input: { to: string; approvalId: string; taskTitle: string }) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  const contentSid = process.env.TWILIO_CONTENT_SID;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!accountSid || !authToken || !from || !contentSid || !appUrl) return { sent: false, reason: "Twilio template messaging is not configured." };

  const client = twilio(accountSid, authToken);
  const approvalUrl = new URL(`/approvals/${input.approvalId}`, appUrl).toString();
  await client.messages.create({
    from,
    to: `whatsapp:${input.to}`,
    contentSid,
    contentVariables: JSON.stringify({ "1": input.taskTitle.slice(0, 120), "2": approvalUrl, "3": input.approvalId }),
  });
  return { sent: true };
}
