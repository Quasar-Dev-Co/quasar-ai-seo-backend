import type { Request, Response } from "express";

import { env } from "../../config/env.js";
import { googleService, GoogleServiceError } from "./google.service.js";

export async function connectController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  try {
    const authUrl = googleService.getAuthUrl(request.user.sub);
    response.json({ authUrl });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function callbackController(request: Request, response: Response) {
  const { code, state, error } = request.query as {
    code?: string;
    state?: string;
    error?: string;
  };

  const frontendUrl = env.FRONTEND_URL;

  if (error) {
    response.redirect(`${frontendUrl}/setting?error=${encodeURIComponent(error)}`);
    return;
  }

  if (!code || !state) {
    response.redirect(`${frontendUrl}/setting?error=missing_params`);
    return;
  }

  try {
    await googleService.handleCallback(code, state);
    response.redirect(`${frontendUrl}/setting?google=connected`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "callback_failed";
    response.redirect(`${frontendUrl}/setting?error=${encodeURIComponent(message)}`);
  }
}

export async function statusController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  try {
    const status = await googleService.getStatus(request.user.sub);
    response.json(status);
  } catch {
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function disconnectController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  try {
    await googleService.disconnect(request.user.sub);
    response.json({ success: true });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function searchConsoleSitesController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  try {
    const sites = await googleService.getSearchConsoleSites(request.user.sub);
    response.json({ sites });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function searchConsoleAnalyticsController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteUrl, startDate, endDate } = request.query as {
    siteUrl?: string;
    startDate?: string;
    endDate?: string;
  };

  if (!siteUrl || !startDate || !endDate) {
    response.status(400).json({ message: "siteUrl, startDate, and endDate are required." });
    return;
  }

  try {
    const rows = await googleService.getSearchConsoleAnalytics(
      request.user.sub,
      siteUrl,
      startDate,
      endDate,
    );
    response.json({ rows });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function searchConsoleDailyController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteUrl, startDate, endDate } = request.query as {
    siteUrl?: string;
    startDate?: string;
    endDate?: string;
  };

  if (!siteUrl || !startDate || !endDate) {
    response.status(400).json({ message: "siteUrl, startDate, and endDate are required." });
    return;
  }

  try {
    const rows = await googleService.getSearchConsoleDaily(
      request.user.sub,
      siteUrl,
      startDate,
      endDate,
    );
    response.json({ rows });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function analyticsPropertiesController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  try {
    const properties = await googleService.getAnalyticsProperties(request.user.sub);
    response.json({ properties });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function analyticsDataController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { propertyId, startDate, endDate } = request.query as {
    propertyId?: string;
    startDate?: string;
    endDate?: string;
  };

  if (!propertyId || !startDate || !endDate) {
    response.status(400).json({ message: "propertyId, startDate, and endDate are required." });
    return;
  }

  try {
    const data = await googleService.getAnalyticsData(
      request.user.sub,
      propertyId,
      startDate,
      endDate,
    );
    response.json(data);
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function sheetsListController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  try {
    const sheets = await googleService.getSheets(request.user.sub);
    response.json({ sheets });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function sheetsReadController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { spreadsheetId, range } = request.query as {
    spreadsheetId?: string;
    range?: string;
  };

  if (!spreadsheetId) {
    response.status(400).json({ message: "spreadsheetId is required." });
    return;
  }

  try {
    const data = await googleService.readSheet(
      request.user.sub,
      spreadsheetId,
      range ?? "A1:Z1000",
    );
    response.json(data);
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function sheetsWriteTasksController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { spreadsheetId, tasks } = request.body as {
    spreadsheetId?: string;
    tasks?: Array<Record<string, string | number>>;
  };

  if (!spreadsheetId || !tasks) {
    response.status(400).json({ message: "spreadsheetId and tasks are required." });
    return;
  }

  try {
    const result = await googleService.writeTasksToSheet(
      request.user.sub,
      spreadsheetId,
      tasks,
    );
    response.json(result);
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function sheetsCreateController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { title, sheetTabName, locale, timeZone } = request.body as {
    title?: string;
    sheetTabName?: string;
    locale?: string;
    timeZone?: string;
  };

  if (!title) {
    response.status(400).json({ message: "title is required." });
    return;
  }

  try {
    const result = await googleService.createTaskSheet(request.user.sub, title, {
      sheetTabName,
      locale,
      timeZone,
    });
    response.json(result);
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function sheetsDeleteController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { spreadsheetId } = request.body as { spreadsheetId?: string };

  if (!spreadsheetId) {
    response.status(400).json({ message: "spreadsheetId is required." });
    return;
  }

  try {
    const result = await googleService.deleteSheet(request.user.sub, spreadsheetId);
    response.json(result);
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function sheetsWriteTemplateController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { spreadsheetId, sheetTabName, tasks } = request.body as {
    spreadsheetId?: string;
    sheetTabName?: string;
    tasks?: Array<Record<string, string | number | undefined>>;
  };

  if (!spreadsheetId) {
    response.status(400).json({ message: "spreadsheetId is required." });
    return;
  }

  try {
    const result = await googleService.writeAuditTemplate(
      request.user.sub,
      spreadsheetId,
      sheetTabName ?? "Tasks",
      tasks ?? [],
    );
    response.json(result);
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function sheetsImportTasksController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { spreadsheetId, range } = request.body as {
    spreadsheetId?: string;
    range?: string;
  };

  if (!spreadsheetId) {
    response.status(400).json({ message: "spreadsheetId is required." });
    return;
  }

  try {
    const result = await googleService.importTasksFromSheet(request.user.sub, spreadsheetId, range);
    response.json({ tasks: result });
  } catch (error) {
    if (error instanceof GoogleServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}
