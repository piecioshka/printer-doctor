const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const BUILD_INFO_FILE = "build-info.json";

/** The `.app` bundle that contains the executable, or null when the app does not run from a bundle. */
function bundlePath(executable) {
  const marker = ".app/Contents/MacOS/";
  const index = executable.indexOf(marker);
  return index === -1 ? null : executable.slice(0, index + ".app".length);
}

/**
 * Commit and commit date of the build. The packaged app reads the file
 * written by scripts/build-info.js, a development run asks git.
 */
function readBuildInfo(srcDir) {
  try {
    const info = JSON.parse(readFileSync(path.join(srcDir, BUILD_INFO_FILE), "utf8"));
    if (info && typeof info.commit === "string") {
      return { commit: info.commit, date: typeof info.date === "string" ? info.date : null };
    }
  } catch {
    // No build file, so this is a development run.
  }
  try {
    const [commit, date] = execFileSync("git", ["log", "-1", "--format=%h%n%cI"], {
      cwd: srcDir,
      encoding: "utf8",
    })
      .trim()
      .split("\n");
    return { commit, date: date ?? null };
  } catch {
    return null;
  }
}

const pad = (n) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` in local time. */
function formatDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `0bd0b23 (2026-11-12 16:31)`, in local time; null without build info. */
function formatBuild(info) {
  if (!info) {
    return null;
  }
  const date = info.date ? new Date(info.date) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return info.commit;
  }
  return `${info.commit} (${formatDay(date)} ${pad(date.getHours())}:${pad(date.getMinutes())})`;
}

/**
 * Everything the app leaves on disk, for the Uninstall action. With a data
 * folder moved elsewhere (tests, screenshots) the system locations belong to
 * the real install and stay.
 */
function uninstallTargets({ home, bundle, dataDir, isolated, appName, bundleId }) {
  const targets = [bundle, dataDir];
  if (isolated) {
    return targets;
  }
  const library = path.join(home, "Library");
  return [
    ...targets,
    path.join(library, "Logs", appName),
    path.join(library, "Preferences", `${bundleId}.plist`),
    path.join(library, "Caches", bundleId),
    path.join(library, "HTTPStorages", bundleId),
    path.join(library, "Saved Application State", `${bundleId}.savedState`),
  ];
}

/** A path for people to read: inside the home folder it starts with `~`. */
function displayPath(target, home) {
  if (target === home) {
    return "~";
  }
  return target.startsWith(`${home}/`) ? `~${target.slice(home.length)}` : target;
}

/**
 * The places on disk that hold files of the app right now: the same list the
 * Uninstall action moves to the Trash, without the ones that do not exist.
 */
function appLocations({ exists, ...options }) {
  return uninstallTargets(options)
    .filter((target) => target !== null && exists(target))
    .map((target) => ({ path: target, display: displayPath(target, options.home) }));
}

/** The single dated folder the Uninstall action leaves in the Trash, e.g. `Printer Doctor 2026-11-12`. */
function trashFolderName(appName, date) {
  return `${appName} ${formatDay(date)}`;
}

/**
 * Where each target goes inside the trash folder. Paths keep their place
 * relative to the home folder (or to the disk root outside it), so
 * `Application Support/<App>` and `Logs/<App>` do not collide.
 */
function trashLayout(targets, home, folder) {
  return targets.map((source) => {
    const fromHome = path.relative(home, source);
    const outside = fromHome.startsWith("..") || path.isAbsolute(fromHome);
    const relative = outside ? path.relative("/", source) : fromHome;
    return { source, destination: path.join(folder, relative) };
  });
}

module.exports = {
  BUILD_INFO_FILE,
  appLocations,
  bundlePath,
  displayPath,
  formatBuild,
  readBuildInfo,
  trashFolderName,
  trashLayout,
  uninstallTargets,
};
