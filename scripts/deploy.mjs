#!/usr/bin/env node
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

export function verifyCleanTree(exec = execSync) {
  const status = exec("git status --porcelain", { encoding: "utf8" }).toString().trim();
  if (status.length > 0) {
    throw new Error("Working tree is dirty. Commit or stash changes before deploying.");
  }
}

export function verifyBranchMatch(branch = "main", exec = execSync) {
  const headSha = exec("git rev-parse HEAD", { encoding: "utf8" }).toString().trim();
  const branchSha = exec(`git rev-parse ${branch}`, { encoding: "utf8" }).toString().trim();
  if (headSha !== branchSha) {
    throw new Error(
      `HEAD (${headSha.slice(0, 7)}) does not match "${branch}" (${branchSha.slice(0, 7)}). Fast-forward or check out "${branch}" before deploying.`,
    );
  }
}

export function verifyRemote(remote = "fork", exec = execSync) {
  try {
    const url = exec(`git remote get-url ${remote}`, { encoding: "utf8" }).toString().trim();
    if (!url) {
      throw new Error(`Git remote "${remote}" is missing.`);
    }
  } catch (_err) {
    throw new Error(`Git remote "${remote}" is missing. Add the remote before deploying.`);
  }
}

export function verifyDevlogCommitLinks(devlogPath = path.join(ROOT, "DEVLOG.md")) {
  const devlog = fs.readFileSync(devlogPath, "utf8");
  const lastEntryIndex = devlog.lastIndexOf("\n### ");
  if (lastEntryIndex === -1) return;
  const lastEntry = devlog.slice(lastEntryIndex);
  if (!/https:\/\/github\.com\/charlesroper\/C64_music\/commit\/[0-9a-f]{7,}/i.test(lastEntry)) {
    throw new Error(
      "Latest DEVLOG.md entry has no commit link. Record the commit hash before deploying.",
    );
  }
}

export function deploy(options = {}) {
  const {
    exec = execSync,
    remote = "fork",
    branch = "main",
    log = console.log,
    devlogPath = path.join(ROOT, "DEVLOG.md"),
  } = options;

  log("1. Checking working tree state...");
  verifyCleanTree(exec);

  log(`2. Verifying HEAD matches "${branch}"...`);
  verifyBranchMatch(branch, exec);

  log(`3. Verifying git remote "${remote}" exists...`);
  verifyRemote(remote, exec);

  log("4. Verifying DEVLOG.md commit links...");
  verifyDevlogCommitLinks(devlogPath);

  log("5. Running lint and format check...");
  exec("npm run check:lint", { stdio: "inherit" });

  log("6. Running automated test suite...");
  exec("npm test", { stdio: "inherit" });

  log("7. Running help popover browser checks...");
  exec("npm run check:help-popovers", { stdio: "inherit" });

  log("8. Running layout browser checks...");
  exec("npm run check:layout", { stdio: "inherit" });

  log(`9. Pushing to GitHub Pages (${remote}/${branch})...`);
  exec(`git push ${remote} ${branch}`, { stdio: "inherit" });

  log("10. Deployment status:");
  const commit = exec("git rev-parse --short HEAD", { encoding: "utf8" }).toString().trim();
  log(`Successfully pushed commit ${commit} to ${remote}/${branch}.`);
  log("GitHub Pages URL: https://charlesroper.github.io/C64_music/");
  return { commit, remote, branch };
}

if (import.meta.main) {
  try {
    deploy();
  } catch (err) {
    console.error(`Deployment failed: ${err.message}`);
    process.exit(1);
  }
}
