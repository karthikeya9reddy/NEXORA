"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");

function integerSetting(value, fallback, min, max) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : fallback;
}

function createAdmission(limits) {
  const active = Object.fromEntries(Object.keys(limits).map(key => [key, 0]));
  return {
    acquire(key) {
      if (!Object.hasOwn(active, key) || active[key] >= limits[key]) return null;
      active[key]++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active[key]--;
      };
    },
    snapshot() { return { ...active }; }
  };
}

// Only filenames produced by NEXORA are eligible for removal. Never follow
// symlinks, descend into folders, or delete anything in the media library.
const GENERATED = /^[a-f0-9]{64}\.(?:jpg|mp4|vtt|scene\.json)$/;
const STALE_TEMP = /^[a-f0-9]{64}\.(?:jpg|mp4|vtt|scene\.json)\.tmp-\d+-[a-f0-9]{8}(?:\.(?:jpg|mp4|vtt))?$/;

function createCacheBudget({ roots, maxBytes, maxFiles, reserveBytes, protectedPath = () => false, now = Date.now, io = fs, graceMs = 300000 }) {
  const directories = new Set(roots.map(root => path.resolve(root)));
  let tail = Promise.resolve();
  let inventory = null;
  let lastScan = -Infinity;
  let pressureRetryAt = -Infinity;

  const valid = file => directories.has(path.dirname(path.resolve(file))) && GENERATED.test(path.basename(file));
  const locked = task => {
    const pending = tail.then(task);
    tail = pending.catch(() => {});
    return pending;
  };

  async function regular(file) {
    try {
      const stat = await io.lstat(file);
      return stat.isFile() && !stat.isSymbolicLink() ? stat : null;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  async function scan(collect = false) {
    let bytes = 0, files = 0, candidates = [];
    for (const directory of directories) {
      const directoryStat = await io.lstat(directory);
      if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) throw new Error("Unsafe cache directory.");
      const entries = await io.opendir(directory);
      for await (const entry of entries) {
        if (!entry.isFile() || entry.isSymbolicLink()) continue;
        const file = path.join(directory, entry.name);
        if (!GENERATED.test(entry.name) && !STALE_TEMP.test(entry.name)) continue;
        const stat = await regular(file);
        if (!stat) continue;
        if (STALE_TEMP.test(entry.name)) {
          if (now() - stat.mtimeMs > 86400000 && !protectedPath(file)) {
            await io.unlink(file).catch(() => {});
          }
          continue;
        }
        bytes += stat.size;
        files++;
        if (collect && now() - stat.mtimeMs >= graceMs && !protectedPath(file)) {
          candidates.push({ file, mtime: stat.mtimeMs });
          if (candidates.length >= 1024) {
            candidates.sort((a, b) => a.mtime - b.mtime);
            candidates.length = 512;
          }
        }
      }
    }
    inventory = { bytes, files };
    lastScan = now();
    return candidates.sort((a, b) => a.mtime - b.mtime).slice(0, 512);
  }

  async function freeSpace(directory) {
    const stat = await io.statfs(directory);
    return stat.bavail * stat.bsize;
  }

  async function reclaim(extraBytes, extraFiles, directory, excluded, extraReserve = 0) {
    const fits = () => inventory.bytes + extraBytes <= maxBytes && inventory.files + extraFiles <= maxFiles;
    if (!inventory || now() - lastScan >= 600000) await scan();
    if (fits() && await freeSpace(directory) >= reserveBytes + extraReserve) return;
    if (now() < pressureRetryAt) throw new Error("Generated cache is at capacity. Retry after storage maintenance.");
    const candidates = await scan(true);
    for (const { file } of candidates) {
      if (fits() && await freeSpace(directory) >= reserveBytes + extraReserve) break;
      if (file === excluded || protectedPath(file)) continue;
      const stat = await regular(file);
      if (!stat || now() - stat.mtimeMs < graceMs || protectedPath(file)) continue;
      try {
        await io.unlink(file);
        inventory.bytes -= stat.size;
        inventory.files--;
      } catch (error) {
        if (!["ENOENT", "EBUSY", "EPERM", "EACCES"].includes(error.code)) throw error;
      }
    }
    if (!fits() || await freeSpace(directory) < reserveBytes + extraReserve) {
      pressureRetryAt = now() + 5000;
      throw new Error("Generated cache is at capacity. Retry after storage maintenance.");
    }
  }

  return {
    // Before creating temporary output, preserve free space. Individual
    // encoders are also bounded by the existing process limiter.
    prepare(output) {
      if (!valid(output)) return Promise.reject(new Error("Invalid cache output."));
      return locked(() => reclaim(0, 0, path.dirname(output), output));
    },
    publish(temp, output) {
      if (!valid(output) || path.dirname(temp) !== path.dirname(output) ||
          !STALE_TEMP.test(path.basename(temp)) || !temp.startsWith(output + ".tmp-")) {
        return Promise.reject(new Error("Invalid cache publication."));
      }
      return locked(async () => {
        const incoming = await regular(temp);
        if (!incoming) throw new Error("Missing generated output.");
        const prior = await regular(output);
        await reclaim(incoming.size - (prior?.size || 0), prior ? 0 : 1, path.dirname(output), output);
        await io.rename(temp, output);
        inventory.bytes += incoming.size - (prior?.size || 0);
        inventory.files += prior ? 0 : 1;
      });
    }
  };
}

function isInternalAsset(rawPath) {
  try {
    const decoded = decodeURIComponent(rawPath).replace(/\\/g, "/");
    const parts = decoded.split("/").filter(Boolean);
    return parts.some(part => part === "." || part === ".." ||
      /^(?:thumbnails|previews|subtitles)$/i.test(part)) || decoded.includes("\0");
  } catch {
    return true;
  }
}

module.exports = { integerSetting, createAdmission, createCacheBudget, isInternalAsset };
