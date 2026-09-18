import { mcpConnectionService, McpConnectionServiceError } from "./mcp-connections.service.js";
function handleError(response, error) {
    if (error instanceof McpConnectionServiceError) {
        response.status(error.statusCode).json({ message: error.message });
        return;
    }
    response.status(500).json({ message: "Internal server error." });
}
export async function listMcpConnectionsController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const connections = await mcpConnectionService.list(request.user.sub);
        response.json({ connections });
    }
    catch (error) {
        handleError(response, error);
    }
}
export async function createMcpConnectionController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const { connection, test } = await mcpConnectionService.create(request.user.sub, request.body);
        response.status(201).json({ connection, test });
    }
    catch (error) {
        handleError(response, error);
    }
}
export async function updateMcpConnectionController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const connection = await mcpConnectionService.update(request.user.sub, String(request.params.id), request.body);
        response.json({ connection });
    }
    catch (error) {
        handleError(response, error);
    }
}
export async function deleteMcpConnectionController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const result = await mcpConnectionService.remove(request.user.sub, String(request.params.id));
        response.json(result);
    }
    catch (error) {
        handleError(response, error);
    }
}
export async function testMcpConnectionController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const result = await mcpConnectionService.test(request.user.sub, String(request.params.id));
        response.json(result);
    }
    catch (error) {
        handleError(response, error);
    }
}
export async function listMcpToolsController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const tools = await mcpConnectionService.listTools(request.user.sub);
        response.json({ tools });
    }
    catch (error) {
        handleError(response, error);
    }
}
//# sourceMappingURL=mcp-connections.controller.js.map