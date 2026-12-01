#!/usr/bin/env python3
"""Apply a Codex reply (PR comment containing a ```diff block) to the current checkout.

Used by .github/workflows/codex-apply.yml so Claude does not have to fetch,
unescape and `git am` Codex patches by hand. Also usable locally:

    python3 tools/codex_apply.py --body comment.md --comment-id 123

Exit codes: 0 applied and committed, 2 no usable diff, 3 touched a protected
path, 4 patch did not apply, 5 patch looks truncated (its own diffstat claims
more added lines than the body holds). A one-line JSON summary is printed on stdout.

    python3 tools/codex_apply.py --check-paths PATH [PATH ...]

checks task-sheet paths against the protected list before dispatching (exit 3).
"""
import argparse
import email.header
import html
import json
import re
import subprocess
import sys

# Paths Codex must never change through this channel (see docs/WORKFLOW.md section 6 and AGENTS.md).
DENY = re.compile(
    r"^(\.github/|config/|site/data/|docs/WORKFLOW\.md$|docs/SPEC\.md$|AGENTS\.md$|CLAUDE\.md$|"
    r"tools/)"
)


def extract_diff(body):
    """Return the text between the first ```diff fence and the last closing fence."""
    m = re.search(r"```diff[^\n]*\n", body)
    if not m:
        # 2026-11-27: Codex sometimes posts a bare diff with no fence (PR 510); accept it from the first "diff --git" line.
        m = re.search(r"^diff --git ", body, re.M)
        if not m:
            return None
        rest = body[m.start():]
        end = rest.rfind("\n```")
        text = rest if end < 0 else rest[: end + 1]
        return text if text.endswith("\n") else text + "\n"
    rest = body[m.end():]
    end = rest.rfind("\n```")
    text = rest if end < 0 else rest[: end + 1]
    if "diff --git " not in text:
        return None
    return text if text.endswith("\n") else text + "\n"


def truncation(text):
    """Return (claimed, actual) added lines if the diffstat claims far more than the body holds."""
    m = re.search(r"^ \d+ files? changed, (\d+) insertions?\(\+\)", text, re.M)
    if not m:
        return None
    claimed = int(m.group(1))
    actual = len(re.findall(r"^\+(?!\+\+ )", text, re.M))
    # Added lines in the body should be close to the claim; a big gap means the reply was cut or summarized.
    if claimed > actual * 1.2 + 10:
        return claimed, actual
    return None


def subject_of(text, comment_id):
    m = re.search(r"^Subject: (.+(?:\n[ \t].+)*)", text, re.M)
    subj = "Codex patch"
    if m:
        parts = email.header.decode_header(re.sub(r"\n[ \t]+", " ", m.group(1)))
        subj = "".join(
            p.decode(cs or "utf-8", "replace") if isinstance(p, bytes) else p for p, cs in parts
        )
        subj = re.sub(r"^\[PATCH[^\]]*\]\s*", "", subj).strip() or "Codex patch"
    return f"{subj} (codex comment {comment_id})"


def git(*args, inp=None):
    return subprocess.run(["git", *args], input=inp, text=True, capture_output=True)


def changed_files(text):
    files = set()
    for a, b in re.findall(r"^diff --git a/(\S+) b/(\S+)$", text, re.M):
        files.update([a, b])
    return sorted(files)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--body", help="file holding the comment body")
    ap.add_argument("--check-paths", nargs="+", help="task-sheet paths to test against the protected list")
    ap.add_argument("--comment-id", default="?")
    ap.add_argument("--no-commit", action="store_true")
    a = ap.parse_args(argv)

    if a.check_paths:
        bad = [f for f in a.check_paths if DENY.match(f)]
        print(json.dumps({"ok": not bad, "reason": "protected_path" if bad else "", "files": bad}, ensure_ascii=False))
        return 3 if bad else 0
    if not a.body:
        ap.error("--body is required")
    body = open(a.body, encoding="utf-8").read()
    raw = extract_diff(body)
    if raw is None:
        print(json.dumps({"ok": False, "reason": "no_diff"}, ensure_ascii=False))
        return 2

    # Codex replies are usually plain text but sometimes HTML-escaped; try both.
    candidates = [raw]
    unescaped = html.unescape(raw)
    if unescaped != raw:
        candidates.append(unescaped)

    # 2026-11-29: PR 611 patch came back with U+FFFD in added lines (text damaged when pasted); fail early with a clear reason.
    garbled = [ln[:80] for ln in raw.splitlines() if ln.startswith("+") and "\ufffd" in ln]
    if garbled:
        print(json.dumps({"ok": False, "reason": "garbled", "lines": len(garbled), "sample": garbled[0]}, ensure_ascii=False))
        return 6

    t = truncation(raw)
    if t:
        print(json.dumps({"ok": False, "reason": "truncated", "claimed_added": t[0], "actual_added": t[1]}, ensure_ascii=False))
        return 5

    files = changed_files(raw)
    bad = [f for f in files if DENY.match(f)]
    if bad:
        print(json.dumps({"ok": False, "reason": "protected_path", "files": bad}, ensure_ascii=False))
        return 3

    used = None
    for c in candidates:
        if git("apply", "--check", "--whitespace=nowarn", "-", inp=c).returncode == 0:
            used = c
            break
    if used is None:
        # Fall back to a 3-way apply against the blobs the patch names.
        for c in candidates:
            r = git("apply", "--3way", "--whitespace=nowarn", "-", inp=c)
            if r.returncode == 0:
                used = c
                break
            git("reset", "--hard", "-q")
        if used is None:
            err = git("apply", "--check", "-", inp=raw).stderr.strip().splitlines()[:3]
            print(json.dumps({"ok": False, "reason": "apply_failed", "detail": err}, ensure_ascii=False))
            return 4
    else:
        git("apply", "--index", "--whitespace=nowarn", "-", inp=used)

    git("add", "-A", "--", *files)
    if not a.no_commit:
        r = git(
            "-c", "user.name=Codex", "-c", "user.email=codex@openai.com",
            "commit", "-q", "-m", subject_of(used, a.comment_id),
        )
        if r.returncode != 0:
            print(json.dumps({"ok": False, "reason": "commit_failed", "detail": r.stderr.strip()[:300]}, ensure_ascii=False))
            return 4
    print(json.dumps({"ok": True, "files": files, "escaped": used is not raw}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
