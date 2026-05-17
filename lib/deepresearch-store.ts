/**
 * Simple in-memory store for deep research tasks.
 * Works correctly in dev (single process) and Docker self-hosted deployments.
 */

interface TaskRecord {
  status: "pending" | "completed" | "failed";
  output?: string;
  sources?: Array<{ title: string; url: string }>;
  error?: string;
  createdAt: number;
}

// Module-level store — persists across requests in a single Node.js process
const tasks = new Map<string, TaskRecord>();

// Prune tasks older than 30 minutes to avoid unbounded growth
function pruneOldTasks() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, task] of tasks) {
    if (task.createdAt < cutoff) tasks.delete(id);
  }
}

export function createTask(id: string): void {
  pruneOldTasks();
  tasks.set(id, { status: "pending", createdAt: Date.now() });
}

export function completeTask(
  id: string,
  output: string,
  sources: Array<{ title: string; url: string }>
): void {
  const task = tasks.get(id);
  if (task) {
    task.status = "completed";
    task.output = output;
    task.sources = sources;
  }
}

export function failTask(id: string, error: string): void {
  const task = tasks.get(id);
  if (task) {
    task.status = "failed";
    task.error = error;
  }
}

export function getTask(id: string): TaskRecord | undefined {
  return tasks.get(id);
}
