import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Encrypts secrets we must store (organizations' own OpenRouter keys).
// Format: v1:<iv>:<auth tag>:<ciphertext>, all base64. AES-256-GCM, so a
// changed or forged value fails to decrypt instead of returning garbage.

const VERSION = "v1";
const IV_BYTES = 12;

function getKey(): Buffer {
  const raw = process.env.AI_KEYS_ENCRYPTION_KEY;
  const key = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (key.length !== 32) {
    throw new Error(
      "AI_KEYS_ENCRYPTION_KEY must be set to 32 random bytes in base64 (openssl rand -base64 32)",
    );
  }
  return key;
}

export function encryptSecret(plainText: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, encrypted]
    .map((part) => (typeof part === "string" ? part : part.toString("base64")))
    .join(":");
}

export function decryptSecret(blob: string): string {
  const [version, iv, tag, encrypted] = blob.split(":");
  if (version !== VERSION || !iv || !tag || encrypted === undefined) {
    throw new Error("Unsupported encrypted secret format");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
