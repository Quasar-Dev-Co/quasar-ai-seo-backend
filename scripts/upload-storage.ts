/**
 * Copies a storage folder into the bucket, then reads every file back and compares it.
 * Safe to run again: files already in the bucket with the same content are skipped.
 *
 *   npx tsx scripts/upload-storage.ts [folder]      (default: STORAGE_DIR)
 *
 * The folder must be laid out like STORAGE_DIR (skills/, post-skills/, outputs/, mcp-chat/).
 */
import fs from "node:fs";
import path from "node:path";

import { env } from "../src/config/env.js";
import { getObject, putObject } from "../src/lib/storage.js";

const root = path.resolve(process.argv[2] || env.STORAGE_DIR);

function filesIn(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesIn(full) : entry.isFile() ? [full] : [];
  });
}

const queue = filesIn(root);
const total = queue.length;
let copied = 0;
let same = 0;
let bytes = 0;
const failed: string[] = [];

await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const key = path.relative(root, file).replace(/\\/g, "/");
      try {
        const data = fs.readFileSync(file);
        bytes += data.length;
        if ((await getObject(key))?.body.equals(data)) {
          same += 1;
          continue;
        }
        await putObject(key, data);
        if (!(await getObject(key))?.body.equals(data)) throw new Error("the copy does not match the original");
        copied += 1;
      } catch (error) {
        failed.push(`${key}: ${error instanceof Error ? error.message : error}`);
      }
    }
  }),
);

console.log(`${total} files (${(bytes / 1024 / 1024).toFixed(1)} MB): ${copied} copied and checked, ${same} already there, ${failed.length} failed`);
for (const line of failed) console.log(`  FAILED ${line}`);
process.exit(failed.length ? 1 : 0);
