import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { deepResearch } from "@/lib/valyu";
import { createTask, completeTask, failTask } from "@/lib/deepresearch-store";
import { isSelfHostedMode } from "@/lib/app-mode";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { topic, accessToken } = body;

    if (!topic) {
      return NextResponse.json({ error: "Topic is required" }, { status: 400 });
    }

    const selfHosted = isSelfHostedMode();
    if (!selfHosted && !accessToken) {
      return NextResponse.json(
        { error: "Authentication required", requiresReauth: true },
        { status: 401 }
      );
    }

    const taskId = randomUUID();
    createTask(taskId);

    // Run research in the background without blocking the response.
    // In a single-process deployment (Docker / dev) this resolves correctly.
    deepResearch(topic)
      .then(({ summary, sources }) => completeTask(taskId, summary, sources))
      .catch((err) => failTask(taskId, err instanceof Error ? err.message : "Research failed"));

    return NextResponse.json({ taskId, status: "queued" });
  } catch (error) {
    console.error("Error creating deep research task:", error);
    return NextResponse.json(
      { error: "Failed to create research task" },
      { status: 500 }
    );
  }
}
