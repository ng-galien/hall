import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/*
 * The lock of the test database and its container, shared by e2e/run.mjs and the screen audit: a directory created
 * with mkdir (atomic) and removed at the end of the run. On macOS it is /private/tmp/hall-e2e.lock, the path also taken
 * by hand; elsewhere it lives in the temporary directory of the system.
 */
export const testDatabaseLockDirectory =
  process.platform === "darwin" ? "/private/tmp/hall-e2e.lock" : join(tmpdir(), "hall-e2e.lock");

/* A lock directory without its owner file after this delay was left by a run stopped between mkdir and write. */
const ownerlessGraceMs = 60_000;

/** Whether the process `pid` runs: signal 0 checks without sending; EPERM is a process of another user. */
export function processRuns(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

/**
 * Removes the lock when the process named by its owner file (« pid N ») no longer runs, or when it has no owner file
 * past the grace delay. Returns the owner line of the removed lock, or null when the lock is absent or held.
 */
export function releaseOrphanLock(lockDirectory = testDatabaseLockDirectory) {
  const ownerFile = join(lockDirectory, "owner");
  let owner;
  try {
    owner = existsSync(ownerFile) ? readFileSync(ownerFile, "utf8").trim() : null;
    if (owner === null && Date.now() - statSync(lockDirectory).mtimeMs < ownerlessGraceMs) return null;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  const pid = owner === null ? null : Number(/\bpid (\d+)\b/.exec(owner)?.[1]);
  if (pid !== null && (!Number.isInteger(pid) || processRuns(pid))) return null;
  const current = existsSync(ownerFile) ? readFileSync(ownerFile, "utf8").trim() : null;
  if (current !== owner) return null;
  rmSync(lockDirectory, { recursive: true, force: true });
  return owner ?? "sans propriétaire";
}
