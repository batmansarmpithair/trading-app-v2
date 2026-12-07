import crypto from 'node:crypto';
import { logEvent } from './security.ts';

export type EmailProviderName = 'resend' | 'postmark' | 'ses';

export interface EmailServiceStatus {
  configured: boolean;
  provider: EmailProviderName | null;
  fromEmail: string | null;
  missingVars: string[];
}

export interface SendOtpEmailInput {
  to: string;
  displayName: string;
  otp: string;
  expiresMinutes: number;
}

export interface SendEmailResult {
  ok: boolean;
  configured: boolean;
  provider: EmailProviderName | 'test' | null;
  messageId?: string;
  error?: string;
}

export type TestEmailTransport = (payload: {
  to: string;
  from: string;
  subject: string;
  text: string;
  html: string;
  otp: string;
  expiresMinutes: number;
}) => Promise<{ messageId?: string } | { error: string }>;

let testEmailTransport: TestEmailTransport | null = null;

export function setTestEmailTransport(transport: TestEmailTransport | null): void {
  testEmailTransport = transport;
}

export function getEmailProviderStatus(): EmailServiceStatus {
  if (testEmailTransport) {
    return {
      configured: true,
      provider: 'resend',
      fromEmail: process.env.EMAIL_FROM?.trim() || 'security@keepline.app',
      missingVars: [],
    };
  }

  const rawProvider = String(process.env.EMAIL_PROVIDER || '')
    .trim()
    .toLowerCase();
  const apiKey = String(
    process.env.EMAIL_API_KEY ||
      process.env.RESEND_API_KEY ||
      process.env.POSTMARK_SERVER_TOKEN ||
      ''
  ).trim();
  const fromEmail = String(process.env.EMAIL_FROM || '').trim();
  const awsAccessKey = String(process.env.AWS_ACCESS_KEY_ID || '').trim();
  const awsSecretKey = String(process.env.AWS_SECRET_ACCESS_KEY || '').trim();

  const provider: EmailProviderName | null =
    rawProvider === 'resend' || rawProvider === 'postmark' || rawProvider === 'ses'
      ? rawProvider
      : process.env.RESEND_API_KEY || apiKey.startsWith('re_')
        ? 'resend'
        : process.env.POSTMARK_SERVER_TOKEN
          ? 'postmark'
          : null;

  const missingVars: string[] = [];
  if (!provider) missingVars.push('EMAIL_PROVIDER');
  if (!fromEmail) missingVars.push('EMAIL_FROM');

  if (provider === 'ses') {
    if (!awsAccessKey && !apiKey.includes(':')) missingVars.push('AWS_ACCESS_KEY_ID');
    if (!awsSecretKey && !apiKey.includes(':')) missingVars.push('AWS_SECRET_ACCESS_KEY');
  } else if (!apiKey) {
    missingVars.push('EMAIL_API_KEY');
  }

  return {
    configured: missingVars.length === 0 && Boolean(provider),
    provider,
    fromEmail: fromEmail || null,
    missingVars,
  };
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildVerificationOtpEmail(params: {
  displayName: string;
  otp: string;
  expiresMinutes: number;
  appBaseUrl?: string;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.displayName || 'Trader');
  const safeOtp = escapeHtml(params.otp);
  const baseUrl = (params.appBaseUrl || process.env.APP_BASE_URL || '').trim();

  const subject = 'Your Keepline Authentication Code';

  const text = [
    `Keepline Security Verification`,
    ``,
    `Hello ${params.displayName || 'Trader'},`,
    ``,
    `Your Keepline verification code is:`,
    ``,
    `${params.otp}`,
    ``,
    `This code expires in ${params.expiresMinutes} minutes.`,
    ``,
    `If you did not request this code, you can safely ignore this email.`,
    baseUrl ? `Account workspace: ${baseUrl}` : ``,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#05080E;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#E2E8F0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#05080E;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#0B111C;border:1px solid #1E293B;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px 32px;border-bottom:1px solid #1E293B;">
              <div style="font-size:13px;font-weight:700;letter-spacing:0.22em;color:#FFFFFF;text-transform:uppercase;">KEEPLINE</div>
              <div style="margin-top:6px;font-size:12px;color:#94A3B8;">Authentication &amp; Account Security</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.5;color:#F1F5F9;">
                Hello ${safeName},
              </p>
              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#CBD5E1;">
                Your Keepline verification code is:
              </p>
              <div style="margin:0 0 20px 0;padding:20px;background-color:#060911;border:1px solid rgba(212,175,55,0.38);border-radius:10px;text-align:center;">
                <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:0.32em;color:#D4AF37;">
                  ${safeOtp}
                </div>
                <div style="margin-top:10px;font-size:12px;color:#94A3B8;">
                  This code expires in <strong style="color:#F8FAFC;">${params.expiresMinutes} minutes</strong>.
                </div>
              </div>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#94A3B8;">
                If you did not request this code, you can safely ignore this email. Never share your verification code with anyone.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px;background-color:#070B13;border-top:1px solid #1E293B;font-size:11px;color:#64748B;">
              Sent by Keepline Security${baseUrl ? ` · <a href="${escapeHtml(baseUrl)}" style="color:#94A3B8;text-decoration:none;">${escapeHtml(baseUrl)}</a>` : ''}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: params.from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: body.message || `Resend returned HTTP ${res.status}`,
      };
    }
    return { ok: true, messageId: body.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Resend request failed' };
  } finally {
    clearTimeout(timeout);
  }
}

async function sendViaPostmark(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch('https://api.postmarkapp.com/email', {
      method: 'POST',
      headers: {
        'X-Postmark-Server-Token': params.apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        From: params.from,
        To: params.to,
        Subject: params.subject,
        HtmlBody: params.html,
        TextBody: params.text,
        MessageStream: 'outbound',
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      MessageID?: string;
      Message?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: body.Message || `Postmark returned HTTP ${res.status}`,
      };
    }
    return { ok: true, messageId: body.MessageID };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Postmark request failed' };
  } finally {
    clearTimeout(timeout);
  }
}

function hmacSha256(key: crypto.BinaryLike, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

async function sendViaSes(params: {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const apiKey = String(process.env.EMAIL_API_KEY || '').trim();
  const [splitId, splitSecret] = apiKey.includes(':') ? apiKey.split(':', 2) : ['', ''];
  const accessKeyId = String(process.env.AWS_ACCESS_KEY_ID || splitId || '').trim();
  const secretAccessKey = String(process.env.AWS_SECRET_ACCESS_KEY || splitSecret || '').trim();
  const region = String(process.env.AWS_REGION || 'us-east-1').trim();

  if (!accessKeyId || !secretAccessKey) {
    return {
      ok: false,
      error: 'Amazon SES credentials missing (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY).',
    };
  }

  const host = `email.${region}.amazonaws.com`;
  const endpoint = `https://${host}/v2/email/outbound-emails`;
  const payload = JSON.stringify({
    FromEmailAddress: params.from,
    Destination: { ToAddresses: [params.to] },
    Content: {
      Simple: {
        Subject: { Data: params.subject, Charset: 'UTF-8' },
        Body: {
          Text: { Data: params.text, Charset: 'UTF-8' },
          Html: { Data: params.html, Charset: 'UTF-8' },
        },
      },
    },
  });

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = crypto.createHash('sha256').update(payload, 'utf8').digest('hex');

  const canonicalHeaders = `content-type:application/json\nhost:${host}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-date';
  const canonicalRequest = [
    'POST',
    '/v2/email/outbound-emails',
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/ses/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 'ses');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Host: host,
        'X-Amz-Date': amzDate,
        Authorization: authorization,
      },
      body: payload,
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      MessageId?: string;
      message?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: body.message || `Amazon SES returned HTTP ${res.status}`,
      };
    }
    return { ok: true, messageId: body.MessageId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SES request failed' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendVerificationOtpEmail(
  input: SendOtpEmailInput
): Promise<SendEmailResult> {
  const status = getEmailProviderStatus();
  const { subject, text, html } = buildVerificationOtpEmail({
    displayName: input.displayName,
    otp: input.otp,
    expiresMinutes: input.expiresMinutes,
  });

  if (testEmailTransport) {
    const from = status.fromEmail || 'security@keepline.app';
    const outcome = await testEmailTransport({
      to: input.to,
      from,
      subject,
      text,
      html,
      otp: input.otp,
      expiresMinutes: input.expiresMinutes,
    });
    if ('error' in outcome) {
      return {
        ok: false,
        configured: true,
        provider: 'test',
        error: outcome.error,
      };
    }
    return {
      ok: true,
      configured: true,
      provider: 'test',
      messageId: outcome.messageId,
    };
  }

  if (!status.configured || !status.provider || !status.fromEmail) {
    return {
      ok: false,
      configured: false,
      provider: status.provider,
      error: `Email delivery is not configured on the server. Missing environment variable(s): ${status.missingVars.join(', ')}.`,
    };
  }

  const apiKey = String(
    process.env.EMAIL_API_KEY ||
      process.env.RESEND_API_KEY ||
      process.env.POSTMARK_SERVER_TOKEN ||
      ''
  ).trim();

  let result: { ok: boolean; messageId?: string; error?: string };
  if (status.provider === 'resend') {
    result = await sendViaResend({
      apiKey,
      from: status.fromEmail,
      to: input.to,
      subject,
      text,
      html,
    });
  } else if (status.provider === 'postmark') {
    result = await sendViaPostmark({
      apiKey,
      from: status.fromEmail,
      to: input.to,
      subject,
      text,
      html,
    });
  } else {
    result = await sendViaSes({
      from: status.fromEmail,
      to: input.to,
      subject,
      text,
      html,
    });
  }

  if (!result.ok) {
    logEvent('error', 'email_otp_delivery_failed', {
      provider: status.provider,
      error: result.error || 'Unknown delivery error',
    });
    return {
      ok: false,
      configured: true,
      provider: status.provider,
      error: result.error || 'Email delivery provider rejected the request.',
    };
  }

  logEvent('info', 'email_otp_delivered', {
    provider: status.provider,
    messageId: result.messageId || 'sent',
  });

  return {
    ok: true,
    configured: true,
    provider: status.provider,
    messageId: result.messageId,
  };
}
