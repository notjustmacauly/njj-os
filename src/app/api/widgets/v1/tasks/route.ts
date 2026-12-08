import { authenticateWidget, widgetErrorResponse } from "@/lib/widgets/auth";
import { parseQuery, json, ok, n } from "@/lib/widgets/respond";
import { envelope, num } from "@/lib/widgets/contract";

// Widget — Tasks.
// The owner's own outstanding tasks (not done/posted/cancelled), soonest-due
// first, with how many are open and how many are overdue. Each task carries its
// raw due date so the widget can label "Today / 2d late / Fri" in the phone's
// timezone. Tapping the body opens the Tasks page; the "+ New" button deep-links
// to the create-task form via ?new=1.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Task = { id: string; title: string; board: string; status: string; priority: string | null; due: string | null };
type Tasks = { total: number; overdue: number; items: Task[] };

export async function GET(req: Request) {
  try {
    const { period } = parseQuery(req, "company");
    const { role, supabase } = await authenticateWidget(req);

    const res = await supabase.rpc("ceo_tasks", { p_limit: 20 });
    const t = (ok(res, "tasks") ?? {}) as Partial<Tasks>;

    const data = {
      total: num(n(t.total), "count"),
      overdue: num(n(t.overdue), "count"),
      items: (t.items ?? []).map((it) => ({
        id: it.id,
        title: it.title,
        board: it.board,
        status: it.status,
        priority: it.priority ?? null,
        due: it.due ?? null,
      })),
      deep_link: "/dashboard/tasks",
      new_link: "/dashboard/tasks?new=1",
    };

    const notes = [
      "Outstanding = tasks assigned to you that aren't done, posted or cancelled.",
      "Due = due_date (admin board) or post_date (marketing board); overdue is measured in Asia/Manila.",
    ];
    return json(envelope("tasks", { tier: role, unit: "company", period, period_label: "Open tasks", notes }, data));
  } catch (e) {
    return widgetErrorResponse(e);
  }
}
