import { decryptTotpSecret, encryptTotpSecret } from "./totpEncryption";

/**
 * Encryption at rest for sensitive staff fields (bank account, PAN, UAN, ESI number).
 * Uses the same AES-256-GCM key as the 2FA secrets (TOTP_ENCRYPTION_KEY), so no new server
 * setting is needed. Values are stored as "iv:tag:ciphertext".
 */
export const encryptField = (plaintext: string): string => encryptTotpSecret(plaintext);

export const decryptField = (stored: string): string => decryptTotpSecret(stored);

/** True when the server can encrypt (the key is set and valid). */
export const fieldEncryptionReady = (): boolean => {
  const key = process.env.TOTP_ENCRYPTION_KEY;
  return typeof key === "string" && /^[0-9a-fA-F]{64}$/.test(key);
};

/** "XXXXXX1234": everything but the last four characters hidden. */
export const maskValue = (value: string): string =>
  value.length <= 4 ? "•".repeat(value.length) : `${"•".repeat(Math.min(value.length - 4, 8))}${value.slice(-4)}`;
