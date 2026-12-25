#!/usr/bin/env node
// pr-passer-check.mjs — pure policy evaluator for the PR passer.
//
// No dependencies. Takes PR metadata JSON + a flat policy YAML file and
// decides pass/fail with human-readable reasons. It never runs PR code;
// it only looks at metadata (file names, sizes, labels, check states).
//
// Usage:
//   node pr-passer-check.mjs --policy .github/pr-passer-policy.yml --pr pr.json [--json]
//   node pr-passer-check.mjs --policy policy.yml --pr -        # PR JSON on stdin
//
// Exit codes: 0 = pass, 1 = policy hold (PR waits for KJ), 2 = usage/parse
// error, 3 = pending (only CI state blocks; re-evaluate when CI settles).
// Pending is not a hold: the PR usually opens before CI finishes, and a
// check_suite event from an Actions-created suite does not reliably
// retrigger this workflow, so pending must stay visibly waiting and be
// swept again later instead of posting a terminal HOLD.
//
// PR metadata schema:
//   {
//     "number": 42, "title": "...", "draft": false,
//     "headRef": "muse/fix-preview", "baseRef": "main",
//     "author": "kdmjr0225123",
//     "headRepo": "kdmjr0225123/auc-scholar-match",
//     "baseRepo": "kdmjr0225123/auc-scholar-match",
//     "labels": ["auto-pass"],
//     "files": [{ "filename": "src/App.tsx", "previous_filename": null,
//                 "additions": 10, "deletions": 2 }],
//     "checks": [{ "name": "ci", "status": "completed", "conclusion": "success" }]
//   }

import { readFileSync } from "node:fs";

// ---------- tiny flat-YAML parser ----------
// Supports exactly what pr-passer-policy.yml uses: top-level scalar keys,
// inline lists [a, b], block lists ("- item"), comments, quoted strings.
// Nested maps are rejected loudly instead of being misread.
export function parsePolicyYaml(text) {
  const out = {};
  const lines = text.split(/\r?\n/);
  let currentListKey = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = stripComment(raw);
    if (!line.trim()) continue;
    const listItem = line.match(/^\s*-\s+(.*)$/);
    if (listItem) {
      if (!currentListKey) throw new Error(`policy line ${i + 1}: list item with no key above it`);
      out[currentListKey].push(parseScalar(listItem[1].trim()));
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!kv) throw new Error(`policy line ${i + 1}: cannot parse "${raw.trim()}" (flat key: value only)`);
    const [, key, rest] = kv;
    currentListKey = null;
    if (rest === "") {
      out[key] = [];
      currentListKey = key;
    } else if (rest.startsWith("[")) {
      if (!rest.endsWith("]")) throw new Error(`policy line ${i + 1}: inline list must close on the same line`);
      const inner = rest.slice(1, -1).trim();
      out[key] = inner === "" ? [] : splitInlineList(inner).map((s) => parseScalar(s.trim()));
    } else {
      out[key] = parseScalar(rest.trim());
    }
  }
  return out;
}

function stripComment(line) {
  // A # starts a comment only when preceded by whitespace (or at line start)
  // and not inside quotes. Good enough for this flat policy format.
  let inSingle = false, inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle) inDouble = !inDouble;
    else if (c === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitInlineList(inner) {
  const parts = [];
  let cur = "", inSingle = false, inDouble = false;
  for (const c of inner) {
    if (c === "'" && !inDouble) inSingle = !inSingle;
    if (c === '"' && !inSingle) inDouble = !inDouble;
    if (c === "," && !inSingle && !inDouble) { parts.push(cur); cur = ""; }
    else cur += c;
  }
  if (cur.trim() !== "") parts.push(cur);
  return parts;
}

function parseScalar(s) {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s === "true") return true;
  if (s === "false") return false;
  if (/^-?\d+$/.test(s)) return Number(s);
  return s;
}

// ---------- glob matching ----------
// Supports ** (any depth, including zero directories), * (within a segment), ?
export function globMatch(pattern, path, options = {}) {
  const re = globToRegExp(pattern, options.caseInsensitive === true);
  return re.test(path);
}

function globToRegExp(pattern, caseInsensitive = false) {
  let re = "^";
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i];
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        // **/  -> zero or more directories;  /** at end -> everything under
        if (pattern[i + 2] === "/") { re += "(?:.*/)?"; i += 3; }
        else { re += ".*"; i += 2; }
      } else {
        re += "[^/]*"; i += 1;
      }
    } else if (c === "?") {
      re += "[^/]"; i += 1;
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&"); i += 1;
    }
  }
  return new RegExp(re + "$", caseInsensitive ? "i" : "");
}

// ---------- policy evaluation ----------
const LOCKFILES = [
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb",
  "Cargo.lock", "Gemfile.lock", "poetry.lock", "composer.lock", "go.sum",
];

function isLockfile(filename) {
  const base = filename.split("/").pop();
  return LOCKFILES.includes(base);
}

const DEFAULT_BLOCKED_EXTENSIONS = [
  // Images / icons / fonts: binary assets report 0 additions/deletions,
  // so size caps cannot see them. Asset swaps wait for KJ.
  "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "tif", "tiff",
  "ico", "icns", "svg", "woff", "woff2", "ttf", "otf", "eot",
  // Archives and executables.
  "zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar",
  "exe", "dll", "so", "dylib", "bin", "wasm",
  // Media / documents that size caps cannot meaningfully review.
  "pdf", "mp3", "mp4", "mov", "webm", "wav", "ogg",
];

function extensionOf(filename) {
  const base = String(filename ?? "").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

export function evaluate(pr, policy) {
  const reasons = [];
  const pendingReasons = [];
  const labels = pr.labels ?? [];
  const files = pr.files ?? [];
  const headRef = pr.headRef ?? "";
  const baseRef = pr.baseRef ?? "";

  // Empty PRs never pass: nothing to merge is not a routine change,
  // and a zero-file diff usually means the metadata fetch went wrong.
  if (files.length === 0) {
    reasons.push("PR changes no files — empty PRs never auto-pass.");
  }

  // Base branch must be explicitly allowed. A stacked PR into a feature
  // branch must not auto-merge just because its head branch qualifies.
  const allowedBases = policy.allowed_base_branches ?? ["main"];
  if (allowedBases.length > 0 && !allowedBases.includes(baseRef)) {
    reasons.push(
      `Base branch "${baseRef}" is not allowed for auto-pass (allowed: ${allowedBases.join(", ")}). ` +
      `Stacked/feature-base PRs wait for KJ.`
    );
  }

  // Author allowlist (when set): only these logins' PRs can auto-pass.
  const allowedAuthors = policy.allowed_authors ?? [];
  if (allowedAuthors.length > 0 && !allowedAuthors.includes(pr.author ?? "")) {
    reasons.push(
      `Author "${pr.author ?? "(unknown)"}" is not in allowed_authors (${allowedAuthors.join(", ")}) — waits for KJ.`
    );
  }

  // Fork heads never qualify when same-repo head is required: a fork can
  // name its branch muse/* too. Missing repo metadata also holds.
  if (policy.require_same_repo_head === true) {
    if (!pr.headRepo || !pr.baseRepo || pr.headRepo !== pr.baseRepo) {
      reasons.push(
        `Head repo "${pr.headRepo ?? "(unknown)"}" is not the base repo "${pr.baseRepo ?? "(unknown)"}" — ` +
        `fork PRs never auto-pass.`
      );
    }
  }

  // Drafts never pass.
  if (pr.draft) reasons.push("PR is a draft — drafts never auto-pass.");

  // Hold labels always win.
  for (const hold of policy.blocked_labels ?? ["hold", "needs-kj"]) {
    if (labels.includes(hold)) reasons.push(`Label "${hold}" is set — this PR waits for KJ.`);
  }

  // Must qualify: allowed branch prefix OR allowed label.
  const prefixes = policy.allowed_branch_prefixes ?? ["muse/"];
  const allowedLabels = policy.allowed_labels ?? ["auto-pass"];
  const qualifiedByBranch = prefixes.some((p) => headRef.startsWith(p));
  const qualifiedByLabel = allowedLabels.some((l) => labels.includes(l));
  if (!qualifiedByBranch && !qualifiedByLabel) {
    reasons.push(
      `Not qualified for auto-pass: branch "${headRef}" has no allowed prefix (${prefixes.join(", ")})` +
      (allowedLabels.length > 0
        ? ` and no allowed label (${allowedLabels.join(", ")}).`
        : ` (labels alone never qualify in this policy).`)
    );
  }

  // Size limits. Lockfile churn does not count toward the line budget
  // (a dependency bump should not eat the whole allowance), but lockfiles
  // still count as files and still obey blocked paths.
  const countLockfileLines = policy.count_lockfile_lines === true;
  let countedLines = 0;
  for (const f of files) {
    if (isLockfile(f.filename) && !countLockfileLines) continue;
    countedLines += (f.additions ?? 0) + (f.deletions ?? 0);
  }
  const maxFiles = policy.max_files_changed ?? 40;
  const maxLines = policy.max_lines_changed ?? 1500;
  if (files.length > maxFiles) {
    reasons.push(`Too many files: ${files.length} changed, limit is ${maxFiles}. Split the workstream or wait for KJ.`);
  }
  if (countedLines > maxLines) {
    reasons.push(`Too many lines: ${countedLines} counted (lockfiles excluded), limit is ${maxLines}.`);
  }

  // Blocked paths: any hit stops the PR. Matching is case-insensitive so
  // src/Privacy.tsx cannot slip past "**/privacy*", and a rename's
  // previous_filename is checked too — renaming a sensitive file to a
  // bland name (or vice versa) still waits for KJ.
  const blockedPaths = policy.blocked_paths ?? [];
  const blockedExtensions = (policy.blocked_extensions ?? DEFAULT_BLOCKED_EXTENSIONS)
    .map((e) => String(e).toLowerCase().replace(/^\./, ""));
  for (const f of files) {
    const names = [f.filename, f.previous_filename].filter(Boolean);
    for (const name of names) {
      for (const pattern of blockedPaths) {
        if (globMatch(pattern, name, { caseInsensitive: true })) {
          reasons.push(`Blocked path: "${name}" matches "${pattern}" — sensitive area, waits for KJ.`);
          break;
        }
      }
      // Binary/asset extensions: additions/deletions are 0 for binaries,
      // so the size caps above are blind to them.
      const ext = extensionOf(name);
      if (ext && blockedExtensions.includes(ext)) {
        reasons.push(
          `Blocked file type: "${name}" (.${ext}) — binary/asset changes wait for KJ ` +
          `(size caps cannot review them).`
        );
      }
    }
  }

  // CI gate. Auto-merge alone would merge instantly if branch protection
  // does not require the checks, so the passer itself verifies green CI
  // before enabling auto-merge.
  if (policy.require_ci_green !== false) {
    const checks = (pr.checks ?? []).filter(
      (c) => !(policy.ignore_check_names ?? []).includes(c.name)
    );
    const required = policy.required_checks ?? [];
    const minChecks = policy.min_checks ?? 1;
    if (required.length > 0) {
      // Named required checks must conclude exactly "success".
      // "neutral"/"skipped" means the gate did not actually run — in
      // airtight mode that holds, it does not pass.
      for (const name of required) {
        const c = checks.find((x) => x.name === name);
        if (!c) pendingReasons.push(`Required check "${name}" has not reported yet.`);
        else if (c.status !== "completed") pendingReasons.push(`Required check "${name}" is still ${c.status}.`);
        else if (c.conclusion !== "success") {
          reasons.push(`Required check "${name}" concluded "${c.conclusion}" — required checks must succeed, not skip.`);
        }
      }
      // Any other reported check that is pending or failing also holds;
      // neutral/skipped is tolerated only for non-required checks.
      for (const c of checks) {
        if (required.includes(c.name)) continue;
        if (c.status !== "completed") pendingReasons.push(`Check "${c.name}" is still ${c.status}.`);
        else if (!["success", "neutral", "skipped"].includes(c.conclusion)) {
          reasons.push(`Check "${c.name}" concluded "${c.conclusion}".`);
        }
      }
      if (checks.length < minChecks) {
        pendingReasons.push(`Only ${checks.length} CI check(s) reported, need at least ${minChecks}.`);
      }
    } else if (checks.length < minChecks) {
      pendingReasons.push(
        `No CI checks reported on the head commit yet (need at least ${minChecks}). ` +
        `If this repo has no CI, set require_ci_green: false in the policy — deliberately, not by accident.`
      );
    } else {
      for (const c of checks) {
        if (c.status !== "completed") pendingReasons.push(`Check "${c.name}" is still ${c.status}.`);
        else if (!["success", "neutral", "skipped"].includes(c.conclusion)) {
          reasons.push(`Check "${c.name}" concluded "${c.conclusion}".`);
        }
      }
    }
  }

  const state = reasons.length > 0 ? "hold" : pendingReasons.length > 0 ? "pending" : "pass";
  return {
    pass: state === "pass",
    state,
    reasons,
    pendingReasons,
    stats: {
      filesChanged: files.length,
      countedLines,
      labels,
      headRef,
      baseRef,
      author: pr.author ?? null,
      draft: Boolean(pr.draft),
    },
  };
}

// ---------- CLI ----------
function main(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--policy") args.policy = argv[++i];
    else if (argv[i] === "--pr") args.pr = argv[++i];
    else if (argv[i] === "--json") args.json = true;
    else if (argv[i] === "--help" || argv[i] === "-h") args.help = true;
    else { console.error(`unknown argument: ${argv[i]}`); return 2; }
  }
  if (args.help || !args.policy || !args.pr) {
    console.error("usage: node pr-passer-check.mjs --policy <policy.yml> --pr <pr.json|-> [--json]");
    return args.help ? 0 : 2;
  }
  let policy, pr;
  try {
    policy = parsePolicyYaml(readFileSync(args.policy, "utf8"));
    pr = JSON.parse(args.pr === "-" ? readFileSync(0, "utf8") : readFileSync(args.pr, "utf8"));
  } catch (e) {
    console.error(`pr-passer: ${e.message}`);
    return 2;
  }
  const verdict = evaluate(pr, policy);
  if (args.json) {
    console.log(JSON.stringify(verdict, null, 2));
  } else if (verdict.state === "pass") {
    console.log(`PASS — ${verdict.stats.filesChanged} files, ${verdict.stats.countedLines} counted lines, branch ${verdict.stats.headRef}`);
  } else if (verdict.state === "pending") {
    console.log("WAITING — policy passes so far; CI has not settled:");
    for (const r of verdict.pendingReasons) console.log(`  - ${r}`);
  } else {
    console.log("HOLD — this PR waits for KJ:");
    for (const r of verdict.reasons) console.log(`  - ${r}`);
    for (const r of verdict.pendingReasons) console.log(`  - (also pending) ${r}`);
  }
  return verdict.state === "pass" ? 0 : verdict.state === "pending" ? 3 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
