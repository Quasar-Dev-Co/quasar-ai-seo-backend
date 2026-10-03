import { Router } from "express";

import {
  accountsListController,
  accountRemoveController,
  accountPrimaryController,
  connectController,
  callbackController,
  statusController,
  disconnectController,
  searchConsoleSitesController,
  searchConsoleAnalyticsController,
  searchConsoleDailyController,
  searchConsoleDimensionController,
  urlInspectionController,
  sitemapsListController,
  sitemapSubmitController,
  sitemapDeleteController,
  analyticsPropertiesController,
  analyticsDataController,
  analyticsReportController,
  analyticsRealtimeController,
  sheetsListController,
  sheetsReadController,
  sheetsWriteTasksController,
  sheetsCreateController,
  sheetsDeleteController,
  sheetsWriteTemplateController,
  sheetsImportTasksController,
} from "./google.controller.js";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";

export const googleRouter = Router();

googleRouter.get("/connect", requireAuth, requireSuperUser, connectController);
googleRouter.get("/callback", callbackController);
googleRouter.get("/status", requireAuth, statusController);
googleRouter.post("/disconnect", requireAuth, requireSuperUser, disconnectController);
googleRouter.get("/accounts", requireAuth, accountsListController);
googleRouter.delete("/accounts/:accountId", requireAuth, requireSuperUser, accountRemoveController);
googleRouter.post("/accounts/:accountId/primary", requireAuth, requireSuperUser, accountPrimaryController);
googleRouter.get("/search-console/sites", requireAuth, searchConsoleSitesController);
googleRouter.get("/search-console/analytics", requireAuth, searchConsoleAnalyticsController);
googleRouter.get("/search-console/daily", requireAuth, searchConsoleDailyController);
googleRouter.get("/search-console/dimension", requireAuth, searchConsoleDimensionController);
googleRouter.get("/search-console/inspect-url", requireAuth, urlInspectionController);
googleRouter.get("/search-console/sitemaps", requireAuth, sitemapsListController);
googleRouter.post("/search-console/sitemaps/submit", requireAuth, sitemapSubmitController);
googleRouter.post("/search-console/sitemaps/delete", requireAuth, sitemapDeleteController);
googleRouter.get("/analytics/properties", requireAuth, analyticsPropertiesController);
googleRouter.get("/analytics/data", requireAuth, analyticsDataController);
googleRouter.get("/analytics/report", requireAuth, analyticsReportController);
googleRouter.get("/analytics/realtime", requireAuth, analyticsRealtimeController);
googleRouter.get("/sheets", requireAuth, sheetsListController);
googleRouter.get("/sheets/read", requireAuth, sheetsReadController);
googleRouter.post("/sheets/write-tasks", requireAuth, sheetsWriteTasksController);
googleRouter.post("/sheets/create", requireAuth, sheetsCreateController);
googleRouter.post("/sheets/delete", requireAuth, sheetsDeleteController);
googleRouter.post("/sheets/write-template", requireAuth, sheetsWriteTemplateController);
googleRouter.post("/sheets/import-tasks", requireAuth, sheetsImportTasksController);
