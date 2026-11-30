import { db } from "@/db/client";
import { metadata, user as User } from "@/db/schema";
import { isAuthorized } from "@/lib/isAuthorized";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

const MAX_NAME_CHARS = 100;
const MAX_LINKS_CHARS = 2000;

/** Accepts "example.com" as well as full URLs; returns null if invalid. */
function normalizeWebsiteUrl(value: string): string | null {
  const trimmed = value.trim();
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

export async function POST(req: NextRequest) {
  try {
    const session = await isAuthorized();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return badRequest("Request body must be a JSON object");
    }
    const { business_name, website_url, external_links } = body as Record<
      string,
      unknown
    >;

    if (typeof business_name !== "string" || !business_name.trim()) {
      return badRequest("Business name is required");
    }
    if (business_name.trim().length > MAX_NAME_CHARS) {
      return badRequest(
        `Business name must be at most ${MAX_NAME_CHARS} characters`,
      );
    }
    if (typeof website_url !== "string" || !website_url.trim()) {
      return badRequest("Website URL is required");
    }
    const websiteUrl = normalizeWebsiteUrl(website_url);
    if (!websiteUrl) {
      return badRequest("Website URL must be a valid address like example.com");
    }
    if (
      external_links !== undefined &&
      external_links !== null &&
      (typeof external_links !== "string" ||
        external_links.length > MAX_LINKS_CHARS)
    ) {
      return badRequest(
        `External links must be text of at most ${MAX_LINKS_CHARS} characters`,
      );
    }

    const [dbUser] = await db
      .select({ id: User.id })
      .from(User)
      .where(eq(User.email, session.email))
      .limit(1);

    if (!dbUser) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // One profile per organization; the unique index makes this race-free.
    const [record] = await db
      .insert(metadata)
      .values({
        organization_id: session.organization_id,
        user_id: dbUser.id,
        business_name: business_name.trim(),
        website_url: websiteUrl,
        external_links:
          typeof external_links === "string" && external_links.trim()
            ? external_links.trim()
            : null,
      })
      .onConflictDoNothing({ target: metadata.organization_id })
      .returning();

    if (!record) {
      return NextResponse.json(
        { error: "Workspace metadata already exists" },
        { status: 409 },
      );
    }

    return NextResponse.json({ data: record }, { status: 201 });
  } catch (error) {
    console.error("Error storing metadata:", error);
    return NextResponse.json(
      { error: "Failed to save workspace info" },
      { status: 500 },
    );
  }
}
