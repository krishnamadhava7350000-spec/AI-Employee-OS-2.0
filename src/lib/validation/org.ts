import { z } from "zod";

export const orgNameSchema = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters")
  .max(80, "Use at most 80 characters");

export const createOrgSchema = z.object({ name: orgNameSchema });

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Enter your email")
  .max(254, "That email is too long")
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address");

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use at most 72 characters");

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(72),
});

export const signUpSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

/** Stable, URL-safe slug; the DB constraint remains the final authority. */
export function slugifyOrgName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return base.length >= 2 ? base : "workspace";
}

export function withSlugSuffix(base: string, suffix: string): string {
  const safeSuffix = suffix.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
  return `${base.slice(0, 48)}-${safeSuffix}`.slice(0, 60);
}

/** Prevent open redirects in ?next= handling. */
export function safeInternalPath(
  value: string | null | undefined,
  fallback: string,
): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.trim() !== value ||
    Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    value.includes("\\")
  ) {
    return fallback;
  }
  return value;
}
