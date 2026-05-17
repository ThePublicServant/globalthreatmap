import { NextResponse } from "next/server";
import { getTask } from "@/lib/deepresearch-store";
import { isSelfHostedMode } from "@/lib/app-mode";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ taskId: string }> }
) {
  try {
    const { taskId } = await params;
    const { searchParams } = new URL(request.url);
    const accessToken = searchParams.get("accessToken");

    if (!taskId) {
      return NextResponse.json({ error: "Task ID is required" }, { status: 400 });
    }

    const selfHosted = isSelfHostedMode();
    if (!selfHosted && !accessToken) {
      return NextResponse.json(
        { error: "Authentication required", requiresReauth: true },
        { status: 401 }
      );
    }

    const task = getTask(taskId);
    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    if (task.status === "completed") {
      return NextResponse.json({
        taskId,
        status: "completed",
        output: task.output,
        sources: task.sources,
      });
    }

    if (task.status === "failed") {
      return NextResponse.json({
        taskId,
        status: "failed",
        error: task.error,
      });
    }

    return NextResponse.json({ taskId, status: "pending" });
  } catch (error) {
    console.error("Error checking deep research status:", error);
    return NextResponse.json(
      { error: "Failed to check task status" },
      { status: 500 }
    );
  }
}
