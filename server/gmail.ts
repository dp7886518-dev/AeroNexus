import { isValidEmail } from './security.ts';

export interface GmailSendResult {
  ok: boolean;
  messageId?: string;
  status?: number;
  code?: 'TOKEN_INVALID' | 'SEND_FAILED' | 'INVALID_INPUT';
  error?: string;
}

function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function buildMimeMessage(params: {
  toEmail: string;
  recipientName: string;
  otpCode: string;
  expiresInMinutes: number;
}): string {
  const safeTo = stripHeaderControls(params.toEmail);
  const safeName = stripHeaderControls(params.recipientName || 'Operator').slice(0, 80);
  const safeOtp = params.otpCode.replace(/\D/g, '').slice(0, 6);
  const expiresMins = Math.max(1, Math.min(30, Math.round(params.expiresInMinutes)));
  const subject = 'AeroNexus Verification Code (OTP)';
  const boundary = `aeronexus_otp_${Date.now().toString(16)}`;

  const plainText = [
    `Hello ${safeName},`,
    '',
    `Your AeroNexus sign-in verification code is: ${safeOtp}`,
    '',
    `This one-time passcode expires in ${expiresMins} minutes and locks after 5 incorrect attempts.`,
    'If you did not request this code, please ignore this email and consider rotating your password.',
    '',
    'AeroNexus Aviation Operations Command Platform',
  ].join('\r\n');

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#070B14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#F4F7FC;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;margin:0 auto;background:#0D1422;border:1px solid #1D2B44;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 20px 28px;">
          <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#00D9FF;font-weight:600;">
            AeroNexus Command Security
          </div>
          <h1 style="margin:10px 0 0 0;font-size:22px;line-height:1.3;color:#F4F7FC;">
            Your Login Verification Code
          </h1>
          <p style="margin:12px 0 0 0;font-size:14px;line-height:1.6;color:#91A0B5;">
            Hello ${escapeHtml(safeName)}, enter the 6-digit one-time passcode below to complete your sign-in to AeroNexus.
          </p>
          <div style="margin:24px 0;padding:18px;border-radius:12px;background:#070B14;border:1px solid #00D9FF;text-align:center;">
            <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:32px;letter-spacing:0.35em;font-weight:700;color:#00D9FF;">
              ${escapeHtml(safeOtp)}
            </span>
          </div>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#91A0B5;">
            This code expires in <strong style="color:#F4F7FC;">${expiresMins} minutes</strong>, works once, and locks after 5 failed attempts.
          </p>
          <p style="margin:16px 0 0 0;font-size:12px;line-height:1.5;color:#6B7E99;">
            If you did not try to sign in, you can safely ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return [
    `To: ${safeTo}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    plainText,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    html,
    '',
    `--${boundary}--`,
  ].join('\r\n');
}

export async function sendOtpViaGmail(params: {
  accessToken: string;
  toEmail: string;
  recipientName: string;
  otpCode: string;
  expiresInMinutes: number;
}): Promise<GmailSendResult> {
  const token = params.accessToken.trim();
  if (!token || token.length > 4096 || /[\s\r\n]/.test(token)) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_INVALID',
      error: 'Invalid Gmail authorization token. Please reconnect Gmail.',
    };
  }

  if (!isValidEmail(params.toEmail) || !/^\d{6}$/.test(params.otpCode)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'Invalid email recipient or verification code format.',
    };
  }

  const raw = toBase64Url(buildMimeMessage(params));

  try {
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(12000),
    });

    if (response.ok) {
      const data = (await response.json().catch(() => ({}))) as { id?: string };
      return { ok: true, messageId: data.id };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 401,
        code: 'TOKEN_INVALID',
        error:
          'Gmail send permission expired or was not granted. Please reconnect your Google account and try again.',
      };
    }

    return {
      ok: false,
      status: 502,
      code: 'SEND_FAILED',
      error: `Gmail could not deliver the OTP email (HTTP ${response.status}). Please try again.`,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      code: 'SEND_FAILED',
      error: 'Unable to reach Gmail to send the OTP email. Please try again.',
    };
  }
}
