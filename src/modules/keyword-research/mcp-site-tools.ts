import type { WordPressSite } from "@prisma/client";

import { siteProblem } from "./mcp-patch-content.js";

// MCP Chat: site tools — menus, site setup, media, the plugin list and UpdraftPlus
// backups — through the routes of Quasar AI SEO plugin 2.2.0+ (includes/quasar-site-tools.php).
//
// Changes that remove something or can hurt the site in search (deleting a menu, menu
// item or file; hiding the site from search engines; changing the permalink structure)
// need confirm: true, which the chat only sends after the user agreed.
// Installing, updating or switching plugins on/off is not offered: with it, anyone
// holding the site token could run new code on the site.

const siteProp = {
  siteId: { type: "string", description: "The WordPress site ID (optional — uses the chat's website automatically)." },
  siteUrl: { type: "string", description: "The WordPress site URL (optional — uses the chat's website automatically)." },
};
const confirmProp = { confirm: { type: "boolean", description: "Set to true only after the user explicitly agreed to this change (needed for deletes, hiding the site from search engines and permalink changes)." } };

export const SITE_TOOLS = [
  {
    type: "function",
    function: {
      name: "manage_menus",
      description:
        "Manage the WordPress site's navigation menus. Actions: list (menus and the theme's menu locations), list_items, create (a new menu), add_item (a page/post/category by object_id, or a custom url), update_item (title, link, parent, position, new tab), delete_item, delete (a whole menu), assign_location (show a menu in a theme location, menu_id 0 removes it). Always list first to get the IDs.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "list_items", "create", "add_item", "update_item", "delete_item", "delete", "assign_location"] },
          menu_id: { type: "number", description: "Menu ID (list_items, add_item, delete, assign_location)." },
          item_id: { type: "number", description: "Menu item ID (update_item, delete_item)." },
          name: { type: "string", description: "Name of the new menu (create)." },
          title: { type: "string", description: "Label shown in the menu (add_item, update_item). Leave empty to use the page's own title." },
          object_id: { type: "number", description: "ID of the page, post or category the item links to (add_item, update_item)." },
          object_type: { type: "string", description: "Only for categories/tags: the taxonomy, e.g. \"category\"." },
          url: { type: "string", description: "Custom link (add_item, update_item) when it is not a page/post/category." },
          parent_id: { type: "number", description: "Menu item ID to nest under (0 = top level)." },
          position: { type: "number", description: "Order in the menu (1 = first)." },
          new_tab: { type: "boolean", description: "Open the link in a new tab." },
          location: { type: "string", description: "Theme menu location slug from list (assign_location)." },
          ...confirmProp,
          ...siteProp,
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_site_setup",
      description:
        "Read or change the WordPress site's basic setup. action get: title, tagline, homepage and posts page, permalink structure, time zone, date/time format, posts per page, search engine visibility, comments, site icon, theme and WordPress version. action update: pass only the settings to change in `settings`. Keys: blogname, blogdescription, show_on_front (\"posts\"|\"page\"), page_on_front, page_for_posts (page IDs), permalink_structure (e.g. \"/%postname%/\"), timezone_string (e.g. \"Europe/Amsterdam\"), date_format, time_format, start_of_week (0-6), posts_per_page, blog_public (1 visible to search engines, 0 hidden), default_comment_status (\"open\"|\"closed\"), site_icon (image media ID).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["get", "update"] },
          settings: { type: "object", description: "Settings to change (update)." },
          ...confirmProp,
          ...siteProp,
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_media",
      description:
        "Work with the WordPress media library. Actions: list (search by text), get (one file's details), update (title, alt text, caption, description), upload_from_url (add a public image/file by its address, optional alt and title), delete (removes the file for good; refused while posts still use it unless even_if_used).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "get", "update", "upload_from_url", "delete"] },
          media_id: { type: "number", description: "Media ID (get, update, delete)." },
          search: { type: "string", description: "Search text (list)." },
          url: { type: "string", description: "Public http(s) address of the file (upload_from_url)." },
          title: { type: "string" },
          alt: { type: "string", description: "Alt text describing the image (good for SEO and accessibility)." },
          caption: { type: "string" },
          description: { type: "string" },
          attach_to: { type: "number", description: "Post ID to attach the upload to (optional)." },
          even_if_used: { type: "boolean", description: "Delete even though posts still show this file (they will show a broken image)." },
          ...confirmProp,
          ...siteProp,
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_plugins",
      description: "List the WordPress site's installed plugins: name, version, active or not, and whether an update is available. Read-only — plugins are installed, updated and switched on/off in WordPress → Plugins.",
      parameters: { type: "object", properties: { ...siteProp } },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_backups",
      description:
        "UpdraftPlus backups on the WordPress site. Actions: status (is UpdraftPlus installed/active, recent backups, jobs running), run (start a backup now: what = all | database | files; it runs in the background), restore (shows the backups and the UpdraftPlus page where the user restores one — restoring is done there, not from the chat). If UpdraftPlus is not installed, tell the user to install it in WordPress → Plugins → Add New (search \"UpdraftPlus\").",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["status", "run", "restore"] },
          what: { type: "string", enum: ["all", "database", "files"], description: "What to back up (run). Default all." },
          ...siteProp,
        },
        required: ["action"],
      },
    },
  },
] as const;

export const SITE_TOOL_NAMES = new Set<string>(SITE_TOOLS.map((t) => t.function.name));

type Site = Pick<WordPressSite, "siteUrl" | "token">;

type CallResult = { ok: boolean; status: number; data: Record<string, any>; code: string; message: string };

async function call(site: Site, method: string, path: string, body?: unknown): Promise<CallResult> {
  const res = await fetch(`${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1${path}`, {
    method,
    headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(method === "GET" ? 20_000 : 90_000),
  });
  const data = ((await res.json().catch(() => null)) ?? {}) as Record<string, any>;
  return { ok: res.ok, status: res.status, data, code: String(data.code ?? ""), message: String(data.message ?? "") };
}

function failure(r: CallResult, site: Site, what: string): string {
  if (r.status === 404 && r.code === "rest_no_route") {
    return `Failed: ${site.siteUrl} runs an older Quasar AI SEO plugin without site tools. Install plugin version 2.2.0 or newer on that site (WordPress → Plugins → Add New → Upload Plugin → Replace current with uploaded), then try again.`;
  }
  if (r.status === 401 || r.status === 403) {
    return r.code === "site_tools_disabled"
      ? "Failed: the site owner switched the Quasar site tools off on this site."
      : "Failed: the WordPress plugin did not accept the connection token. Reconnect the site on the WordPress sites page.";
  }
  return `Failed to ${what} (HTTP ${r.status})${r.message ? `: ${r.message}` : ""}.`;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const int = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : undefined);
const needsConfirm = (what: string) => `Not done yet: ${what} Ask the user to confirm, then call again with confirm: true.`;

function pick(args: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (args[k] !== undefined && args[k] !== null && args[k] !== "") out[k] = args[k];
  return out;
}

async function menus(site: Site, args: Record<string, unknown>): Promise<string> {
  const action = str(args.action);
  const menuId = int(args.menu_id);
  const itemId = int(args.item_id);
  const confirmed = args.confirm === true;
  const itemFields = pick(args, ["title", "object_id", "object_type", "url", "parent_id", "position", "new_tab"]);

  if (action === "list") {
    const r = await call(site, "GET", "/menus");
    if (!r.ok) return failure(r, site, "list the menus");
    const lines = (r.data.menus as any[]).map((m) => `- Menu ${m.id} "${m.name}" — ${m.items} items${m.locations.length ? `, shown in: ${m.locations.join(", ")}` : ", not assigned to a location"}`);
    const locs = (r.data.locations as any[]).map((l) => `- ${l.location} (${l.label}): ${l.menu_id ? `menu ${l.menu_id}` : "empty"}`);
    return `Menus:\n${lines.join("\n") || "- none"}\n\nTheme menu locations:\n${locs.join("\n") || "- this theme has no menu locations (it may use a block-based navigation instead)"}`;
  }
  if (action === "list_items") {
    if (!menuId) return "Error: menu_id is required.";
    const r = await call(site, "GET", `/menus/${menuId}/items`);
    if (!r.ok) return failure(r, site, "list the menu items");
    const items = r.data.items as any[];
    const lines = items.map((i) => `- Item ${i.id} "${i.title}" → ${i.url} (${i.object}${i.object_id ? ` ${i.object_id}` : ""}), position ${i.position}${i.parent_id ? `, under item ${i.parent_id}` : ""}${i.new_tab ? ", new tab" : ""}`);
    return `Menu "${r.data.menu}" — ${items.length} items:\n${lines.join("\n") || "- empty"}`;
  }
  if (action === "create") {
    const name = str(args.name).trim();
    if (!name) return "Error: name is required.";
    const r = await call(site, "POST", "/menus", { name });
    if (!r.ok) return failure(r, site, "create the menu");
    return `Created menu ${r.data.id} "${r.data.name}". It is not shown anywhere yet — use assign_location to place it.`;
  }
  if (action === "add_item") {
    if (!menuId) return "Error: menu_id is required.";
    if (!itemFields.object_id && !itemFields.url) return "Error: give object_id (a page, post or category) or url.";
    const r = await call(site, "POST", `/menus/${menuId}/items`, itemFields);
    if (!r.ok) return failure(r, site, "add the menu item");
    return `Added "${r.data.item.title}" (item ${r.data.item.id}) → ${r.data.item.url} to menu ${menuId}.`;
  }
  if (action === "update_item") {
    if (!itemId) return "Error: item_id is required.";
    const r = await call(site, "PATCH", `/menu-items/${itemId}`, itemFields);
    if (!r.ok) return failure(r, site, "change the menu item");
    return `Menu item ${itemId} is now "${r.data.item.title}" → ${r.data.item.url}, position ${r.data.item.position}.`;
  }
  if (action === "delete_item") {
    if (!itemId) return "Error: item_id is required.";
    if (!confirmed) return needsConfirm(`removing menu item ${itemId} from the menu.`);
    const r = await call(site, "DELETE", `/menu-items/${itemId}`);
    if (!r.ok) return failure(r, site, "remove the menu item");
    return `Removed "${r.data.deleted}" from the menu.`;
  }
  if (action === "delete") {
    if (!menuId) return "Error: menu_id is required.";
    if (!confirmed) return needsConfirm(`deleting menu ${menuId} and all its items (this can't be undone from the chat).`);
    const r = await call(site, "DELETE", `/menus/${menuId}`);
    if (!r.ok) return failure(r, site, "delete the menu");
    return `Deleted menu "${r.data.deleted}".`;
  }
  if (action === "assign_location") {
    const location = str(args.location).trim();
    if (!location || menuId === undefined) return "Error: location and menu_id are required (menu_id 0 empties the location).";
    const r = await call(site, "POST", "/menu-locations", { location, menu_id: menuId });
    if (!r.ok) return failure(r, site, "assign the menu");
    return `${menuId ? `Menu ${menuId} now shows` : "Nothing shows"} in "${location}" (before: ${r.data.previous_menu_id ? `menu ${r.data.previous_menu_id}` : "empty"}).`;
  }
  return "Error: unknown action for manage_menus.";
}

async function setup(site: Site, args: Record<string, unknown>): Promise<string> {
  const action = str(args.action);
  if (action === "get") {
    const r = await call(site, "GET", "/site-setup");
    if (!r.ok) return failure(r, site, "read the site setup");
    return `Site setup:\n${Object.entries(r.data.setup).map(([k, v]) => `- ${k}: ${v === "" ? "(empty)" : v}`).join("\n")}`;
  }
  if (action === "update") {
    const settings = args.settings && typeof args.settings === "object" ? (args.settings as Record<string, unknown>) : {};
    if (!Object.keys(settings).length) return "Error: pass the settings to change in `settings`.";
    if (args.confirm !== true) {
      if ("blog_public" in settings && !settings.blog_public) return needsConfirm("hiding the whole site from search engines (blog_public 0) removes it from Google over time.");
      if ("permalink_structure" in settings) return needsConfirm("changing the permalink structure changes the address of every post and page; old links break unless redirects are set up.");
    }
    const r = await call(site, "PATCH", "/site-setup", settings);
    if (!r.ok) return failure(r, site, "change the site setup");
    const before = r.data.before as Record<string, unknown>;
    const after = r.data.setup as Record<string, unknown>;
    const lines = (r.data.changed as string[]).map((k) => `- ${k}: ${before[k] === "" ? "(empty)" : before[k]} → ${after[k] === "" ? "(empty)" : after[k]}`);
    return `Changed:\n${lines.join("\n")}\n(The old values are listed, so they can be put back on request.)`;
  }
  return "Error: unknown action for manage_site_setup.";
}

async function media(site: Site, args: Record<string, unknown>): Promise<string> {
  const action = str(args.action);
  const id = int(args.media_id);
  if (action === "list") {
    const q = new URLSearchParams({ per_page: "30" });
    if (str(args.search)) q.set("search", str(args.search));
    const r = await call(site, "GET", `/media?${q}`);
    if (!r.ok) return failure(r, site, "list the media");
    const items = (r.data.media as any[]) || [];
    return `${r.data.total ?? items.length} files${str(args.search) ? ` matching "${str(args.search)}"` : ""} (showing ${items.length}):\n${items.map((m) => `- ${m.id} "${m.title}" ${m.mime_type} — alt: ${m.alt || "(none)"} — ${m.url}`).join("\n")}`;
  }
  if (action === "get") {
    if (!id) return "Error: media_id is required.";
    const r = await call(site, "GET", `/media/${id}`);
    if (!r.ok) return failure(r, site, "read the file");
    const m = r.data.media ?? r.data;
    return `File ${id}: "${m.title}" (${m.mime_type}${m.width ? `, ${m.width}×${m.height}` : ""})\nAlt: ${m.alt || "(none)"}\nCaption: ${m.caption || "(none)"}\nURL: ${m.url}`;
  }
  if (action === "update") {
    if (!id) return "Error: media_id is required.";
    const fields = pick(args, ["title", "alt", "caption", "description"]);
    if (!Object.keys(fields).length) return "Error: give title, alt, caption or description to change.";
    const r = await call(site, "PATCH", `/media/${id}`, fields);
    if (!r.ok) return failure(r, site, "update the file");
    return `Updated file ${id}: title "${r.data.title}", alt "${r.data.alt || ""}"${r.data.caption ? `, caption "${r.data.caption}"` : ""}.`;
  }
  if (action === "upload_from_url") {
    if (!/^https?:\/\//i.test(str(args.url))) return "Error: url must be a public http(s) address.";
    const r = await call(site, "POST", "/media/from-url", pick(args, ["url", "title", "alt", "attach_to"]));
    if (!r.ok) return failure(r, site, "upload the file");
    return `Uploaded as file ${r.data.id} "${r.data.title}": ${r.data.url}`;
  }
  if (action === "delete") {
    if (!id) return "Error: media_id is required.";
    if (args.confirm !== true) return needsConfirm(`file ${id} would be deleted for good (WordPress has no trash for media).`);
    const r = await call(site, "DELETE", `/media/${id}${args.even_if_used === true ? "?even_if_used=true" : ""}`);
    if (r.status === 409 && r.code === "in_use") {
      const used = ((r.data.data?.used_in ?? r.data.used_in) as any[] | undefined) ?? [];
      return `Not deleted: the file is still used in ${used.map((u) => `${u.id} "${u.title}"${u.featured ? " (featured image)" : ""}`).join(", ") || "posts on the site"}. Those would show a broken image. Delete anyway only if the user says so (even_if_used: true).`;
    }
    if (!r.ok) return failure(r, site, "delete the file");
    return `Deleted file "${r.data.deleted}".`;
  }
  return "Error: unknown action for manage_media.";
}

async function plugins(site: Site): Promise<string> {
  const r = await call(site, "GET", "/plugins");
  if (!r.ok) return failure(r, site, "list the plugins");
  const list = r.data.plugins as any[];
  const lines = list.map((p) => `- ${p.name} ${p.version} — ${p.active ? "active" : "inactive"}${p.update_available ? `, update to ${p.update_available} available` : ""}`);
  return `${list.length} plugins (${list.filter((p) => p.active).length} active):\n${lines.join("\n")}\n\nPlugins are installed, updated and switched on/off in WordPress → Plugins.`;
}

async function backups(site: Site, args: Record<string, unknown>): Promise<string> {
  const action = str(args.action);
  const statusText = (d: Record<string, any>) => {
    if (!d.installed) return "UpdraftPlus is not installed on this site. Install it in WordPress → Plugins → Add New (search \"UpdraftPlus\") and activate it.";
    if (!d.active) return `UpdraftPlus ${d.version} is installed but not active. Activate it in WordPress → Plugins.`;
    const list = (d.backups as any[]).map((b) => `- ${b.date} (${b.contains.join(", ") || "unknown contents"})`);
    return `UpdraftPlus ${d.version} is active. ${d.jobs_in_progress ? `${d.jobs_in_progress} backup job(s) running. ` : ""}Recent backups:\n${list.join("\n") || "- none yet"}`;
  };
  const r = await call(site, "GET", "/backups");
  if (!r.ok) return failure(r, site, "read the backups");
  if (action === "status") return statusText(r.data);
  if (action === "restore") {
    return `${statusText(r.data)}\n\nRestoring is done in UpdraftPlus itself, so the user can pick exactly what to restore and confirm it: ${r.data.restore_url} → "Existing backups" → Restore next to the backup. (A restore overwrites the site with the backup's contents.)`;
  }
  if (action === "run") {
    if (!r.data.active) return statusText(r.data);
    const what = ["all", "database", "files"].includes(str(args.what)) ? str(args.what) : "all";
    const run = await call(site, "POST", "/backups/run", { what });
    if (!run.ok) return failure(run, site, "start the backup");
    return `Backup of ${what === "all" ? "files and database" : what} started in the background. It usually takes a few minutes; check with action status.${run.data.cron_off ? " Note: WordPress's built-in scheduler is switched off on this site (DISABLE_WP_CRON), so the backup only starts when the server's own cron job runs." : ""}`;
  }
  return "Error: unknown action for manage_backups.";
}

export async function executeSiteTool(name: string, args: Record<string, unknown>, site: Site | null, connectedSites: number): Promise<string> {
  if (!site) return "No connected WordPress site found. Connect the site on the WordPress sites page first.";
  const wrong = siteProblem(args, site, connectedSites);
  if (wrong) return wrong;
  try {
    if (name === "manage_menus") return await menus(site, args);
    if (name === "manage_site_setup") return await setup(site, args);
    if (name === "manage_media") return await media(site, args);
    if (name === "list_plugins") return await plugins(site);
    if (name === "manage_backups") return await backups(site, args);
  } catch (error) {
    return `Failed to reach ${site.siteUrl}: ${error instanceof Error ? error.message : "network error"}.`;
  }
  return `Unknown tool: ${name}`;
}
