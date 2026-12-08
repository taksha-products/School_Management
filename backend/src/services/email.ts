/**
 * Sends the app's own emails (staff invite and password reset links).
 *
 * EMAIL_PROVIDER picks how:
 * - "zeptomail" (default when ZEPTOMAIL_TOKEN is set): Zoho ZeptoMail's send API.
 * - "console": prints the email to the server log. Local development only.
 * - "memory": keeps sent emails in memory for tests (see sentEmailsForTests).
 * With nothing configured, sending fails with a clear "not set up" error.
 */

export interface OutgoingEmail {
  to: { address: string; name?: string };
  subject: string;
  html: string;
  text: string;
}

export interface SendEmailResult {
  success: boolean;
  provider: string;
  error?: string;
}

interface EmailProvider {
  readonly name: string;
  send(email: OutgoingEmail): Promise<SendEmailResult>;
}

/** ZeptoMail send API. Docs: https://www.zoho.com/zeptomail/help/api/email-sending.html */
class ZeptoMailProvider implements EmailProvider {
  readonly name = "zeptomail";

  constructor(
    private readonly token: string,
    private readonly url: string,
    private readonly from: { address: string; name: string }
  ) {}

  async send(email: OutgoingEmail): Promise<SendEmailResult> {
    try {
      const response = await fetch(this.url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          // The token from ZeptoMail's Mail Agent page; it may already carry the prefix.
          Authorization: this.token.startsWith("Zoho-enczapikey ")
            ? this.token
            : `Zoho-enczapikey ${this.token}`
        },
        body: JSON.stringify({
          from: this.from,
          to: [{ email_address: { address: email.to.address, name: email.to.name ?? "" } }],
          subject: email.subject,
          htmlbody: email.html,
          textbody: email.text
        }),
        signal: AbortSignal.timeout(15_000)
      });
      if (response.ok) return { success: true, provider: this.name };

      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string; details?: Array<{ message?: string }> };
        data?: { message?: string };
      };
      const reason =
        payload.error?.details?.[0]?.message ??
        payload.error?.message ??
        payload.data?.message ??
        payload.message;
      return {
        success: false,
        provider: this.name,
        error: `ZeptoMail HTTP ${response.status}${reason ? `: ${reason}` : ""}`
      };
    } catch (error) {
      return {
        success: false,
        provider: this.name,
        error: error instanceof Error ? error.message : "ZeptoMail request failed"
      };
    }
  }
}

class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";

  async send(email: OutgoingEmail): Promise<SendEmailResult> {
    // eslint-disable-next-line no-console
    console.info(`[email:console] to=${email.to.address} subject="${email.subject}"\n${email.text}`);
    return { success: true, provider: this.name };
  }
}

const memoryOutbox: OutgoingEmail[] = [];

class MemoryEmailProvider implements EmailProvider {
  readonly name = "memory";

  async send(email: OutgoingEmail): Promise<SendEmailResult> {
    memoryOutbox.push(email);
    return { success: true, provider: this.name };
  }
}

class UnconfiguredEmailProvider implements EmailProvider {
  readonly name = "none";

  async send(): Promise<SendEmailResult> {
    return {
      success: false,
      provider: this.name,
      error:
        "Email is not set up. Set ZEPTOMAIL_TOKEN and EMAIL_FROM_ADDRESS (or EMAIL_PROVIDER=console for local only)."
    };
  }
}

let provider: EmailProvider | null = null;

const buildProvider = (): EmailProvider => {
  const mode = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (mode === "console") return new ConsoleEmailProvider();
  if (mode === "memory") return new MemoryEmailProvider();

  const token = process.env.ZEPTOMAIL_TOKEN?.trim();
  const fromAddress = process.env.EMAIL_FROM_ADDRESS?.trim();
  if ((mode === undefined || mode === "" || mode === "zeptomail") && token && fromAddress) {
    return new ZeptoMailProvider(
      token,
      // Accounts on Zoho's India data centre use api.zeptomail.in; others use .com etc.
      process.env.ZEPTOMAIL_API_URL?.trim() || "https://api.zeptomail.in/v1.1/email",
      { address: fromAddress, name: process.env.EMAIL_FROM_NAME?.trim() || "EduNex" }
    );
  }
  return new UnconfiguredEmailProvider();
};

export const sendEmail = async (email: OutgoingEmail): Promise<SendEmailResult> => {
  provider ??= buildProvider();
  return provider.send(email);
};

/** Tests: emails sent with EMAIL_PROVIDER=memory, oldest first. */
export const sentEmailsForTests = (): readonly OutgoingEmail[] => memoryOutbox;

export const resetEmailForTests = (): void => {
  provider = null;
  memoryOutbox.length = 0;
};

/** The web app's address for links in emails: APP_URL, else the first FRONTEND_URL. */
export const appUrl = (): string => {
  const raw = process.env.APP_URL?.trim() || process.env.FRONTEND_URL?.split(",")[0]?.trim();
  return (raw || "http://localhost:3000").replace(/\/+$/, "");
};
