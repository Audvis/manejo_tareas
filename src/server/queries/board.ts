import "server-only";
import { cache } from "react";
import {
  fetchBoardColumns,
  type BoardColumnData,
  type BoardStatus,
} from "@/lib/board/cards";
import { createClient } from "@/lib/supabase/server";

/** Statuses of a project in board order (§4.3 `position`). */
export const listStatuses = cache(
  async (projectId: string): Promise<BoardStatus[]> => {
    const supabase = await createClient();
    const { data } = await supabase
      .from("project_statuses")
      .select("id, key, name, category")
      .eq("project_id", projectId)
      .order("position");
    return data ?? [];
  },
);

/** design §10 board: statuses and ticket_cards, done columns capped. */
export async function getBoard(
  projectId: string,
  doneLimit: number,
  includeSubtasks: boolean,
): Promise<BoardColumnData[]> {
  const supabase = await createClient();
  const statuses = await listStatuses(projectId);
  return fetchBoardColumns(
    supabase,
    projectId,
    statuses,
    doneLimit,
    includeSubtasks,
  );
}
