import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAddComment } from "./tools/add_comment";
import { registerAssignTicket } from "./tools/assign_ticket";
import { registerCreateTicket } from "./tools/create_ticket";
import { registerGetErrorEvent } from "./tools/get_error_event";
import { registerGetTicket } from "./tools/get_ticket";
import { registerListMembers } from "./tools/list_members";
import { registerListProjects } from "./tools/list_projects";
import { registerListStatuses } from "./tools/list_statuses";
import { registerSearchTickets } from "./tools/search_tickets";
import { registerTransitionTicket } from "./tools/transition_ticket";
import { registerUpdateTicket } from "./tools/update_ticket";

// design §7.3 (MCP-4): the tool set. Stateless mode builds a fresh server per
// request, so registration must stay cheap and side-effect free.

export const MCP_SERVER_INFO = { name: "manejo-tareas", version: "0.1.0" };

export const MCP_TOOL_NAMES = [
  "list_projects",
  "list_statuses",
  "list_members",
  "search_tickets",
  "get_ticket",
  "get_error_event",
  "create_ticket",
  "update_ticket",
  "transition_ticket",
  "assign_ticket",
  "add_comment",
] as const;

export function registerTools(server: McpServer): void {
  registerListProjects(server);
  registerListStatuses(server);
  registerListMembers(server);
  registerSearchTickets(server);
  registerGetTicket(server);
  registerGetErrorEvent(server);
  registerCreateTicket(server);
  registerUpdateTicket(server);
  registerTransitionTicket(server);
  registerAssignTicket(server);
  registerAddComment(server);
}
