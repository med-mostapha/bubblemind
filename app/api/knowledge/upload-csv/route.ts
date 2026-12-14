import { isAuthorized } from "@/lib/isAuthorized";
import { summarizeMarkdown } from "@/lib/openAI";
import { aiAccessErrorResponse, withAiAccess } from "@/lib/aiAccess";
import { db } from "@/db/client";
import { knowledgeItems } from "@/db/schema";
import { NextRequest, NextResponse } from "next/server";
import {
  MAX_CONTENT_CHARS,
  MAX_UPLOAD_BYTES,
  truncate,
} from "@/lib/knowledgeLimits";

const CSV_MIME_TYPES = new Set([
  "text/csv",
  "application/csv",
  "text/plain",
  // Windows reports .csv files with this type.
  "application/vnd.ms-excel",
  "",
]);

export async function POST(req: NextRequest) {
  try {
    const user = await isAuthorized();
    if (!user) {
      return new Response("Unauthorized", { status: 401 });
    }

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Expected multipart/form-data" },
        { status: 400 },
      );
    }

    const formData = await req.formData();
    const type = formData.get("type") as string;

    if (type !== "upload") {
      return NextResponse.json(
        { error: "Invalid knowledge type for CSV upload" },
        { status: 400 },
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
    }

    if (
      !file.name.toLowerCase().endsWith(".csv") ||
      !CSV_MIME_TYPES.has(file.type)
    ) {
      return NextResponse.json(
        { error: "Only .csv files are supported" },
        { status: 400 },
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `File must be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` },
        { status: 413 },
      );
    }

    const fileContent = truncate(await file.text(), MAX_CONTENT_CHARS);
    if (!fileContent.trim()) {
      return NextResponse.json({ error: "The file is empty" }, { status: 400 });
    }

    // Let the LLM compress the CSV content into a dense, support-oriented summary.
    const summarized = await withAiAccess(user.organization_id, (apiKey) =>
      summarizeMarkdown(fileContent, apiKey),
    );

    await db.insert(knowledgeItems).values({
      organization_id: user.organization_id,
      type: "csv",
      title: file.name,
      raw_content: fileContent,
      summarized_content: summarized,
    });

    return NextResponse.json({
      success: true,
      message: "CSV knowledge source added",
    });
  } catch (error) {
    const aiError = aiAccessErrorResponse(error);
    if (aiError) {
      return NextResponse.json(
        { error: aiError.error },
        { status: aiError.status },
      );
    }
    console.error("Error uploading CSV knowledge:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
