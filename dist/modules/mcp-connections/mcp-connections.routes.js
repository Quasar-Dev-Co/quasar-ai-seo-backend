import { Router } from "express";
import { listMcpConnectionsController, createMcpConnectionController, updateMcpConnectionController, deleteMcpConnectionController, testMcpConnectionController, listMcpToolsController, } from "./mcp-connections.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";
export const mcpConnectionsRouter = Router();
mcpConnectionsRouter.get("/", requireAuth, listMcpConnectionsController);
mcpConnectionsRouter.post("/", requireAuth, createMcpConnectionController);
mcpConnectionsRouter.get("/tools", requireAuth, listMcpToolsController);
mcpConnectionsRouter.patch("/:id", requireAuth, updateMcpConnectionController);
mcpConnectionsRouter.delete("/:id", requireAuth, deleteMcpConnectionController);
mcpConnectionsRouter.post("/:id/test", requireAuth, testMcpConnectionController);
//# sourceMappingURL=mcp-connections.routes.js.map