export function healthController(_request, response) {
    response.json({
        ok: true,
        service: "quasar-ai-seo-backend",
        timestamp: new Date().toISOString(),
    });
}
//# sourceMappingURL=health.controller.js.map