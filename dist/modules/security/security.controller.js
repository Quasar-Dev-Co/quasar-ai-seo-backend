import { securityService } from "./security.service.js";
export async function getTwoFAController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const status = await securityService.getTwoFAStatus(request.user.sub);
    response.json(status);
}
export async function toggleTwoFAController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { enable } = request.body;
    if (enable === undefined) {
        response.status(400).json({ message: "enable field is required." });
        return;
    }
    try {
        if (enable) {
            const result = await securityService.enableTwoFA(request.user.sub);
            response.json(result);
        }
        else {
            const result = await securityService.disableTwoFA(request.user.sub);
            response.json(result);
        }
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "Internal server error.";
        response.status(500).json({ message });
    }
}
export async function getDevicesController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const devices = await securityService.getDevices(request.user.sub);
    response.json({ devices });
}
export async function revokeDeviceController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { sessionId, revokeAll } = request.body;
    try {
        if (revokeAll) {
            await securityService.revokeAllOtherDevices(request.user.sub);
            response.json({ success: true });
            return;
        }
        if (sessionId) {
            await securityService.revokeDevice(request.user.sub, sessionId);
            response.json({ success: true });
            return;
        }
        response.status(400).json({ message: "sessionId or revokeAll is required." });
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "Internal server error.";
        response.status(500).json({ message });
    }
}
//# sourceMappingURL=security.controller.js.map