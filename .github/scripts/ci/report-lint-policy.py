import argparse
import html
import os
import re
import subprocess
import unicodedata
from pathlib import Path


MAX_SECTION_BYTES = 16_384
SUPPRESSION_PATTERN = (
    r"eslint-(disable|enable|env)|eslint[[:space:]]+([[:alnum:]@_./-]+:|[{])"
    r"|@ts-(ignore|expect-error|nocheck)"
)


def diff(head, options, paths=()):
    command = [
        "git",
        "--literal-pathspecs",
        "diff",
        "--merge-base",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--submodule=short",
        *options,
        "HEAD",
        head,
        "--",
        *paths,
    ]
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
        data = process.stdout.read(MAX_SECTION_BYTES + 1)
        truncated = len(data) > MAX_SECTION_BYTES
        if truncated:
            process.terminate()
        elif process.wait():
            raise SystemExit("Unable to read the pull request diff.")

    return data[:MAX_SECTION_BYTES].decode("utf-8", errors="replace"), truncated


def render_section(title, result):
    data, truncated = result
    if not data:
        return ""

    displayed = "".join(
        char if char in "\n\t" or not unicodedata.category(char).startswith("C")
        else f"\\u{{{ord(char):x}}}"
        for char in data
    )
    note = "\nOutput truncated. See the pull request diff for the remaining changes.\n" if truncated else ""
    return f"### {title}\n\n<pre>{html.escape(displayed)}</pre>\n{note}\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("head")
    parser.add_argument("--config", action="append", required=True)
    parser.add_argument("--rules", action="append", required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.head):
        parser.error("The head commit must be a full Git SHA.")

    sections = "".join(
        [
            render_section(
                "Configuration diff for severity, scope, suppressions, and native timer owners",
                diff(args.head, ["--unified=3"], args.config),
            ),
            render_section(
                "Files matching inline suppression directives",
                diff(args.head, ["--name-status", "-G", SUPPRESSION_PATTERN]),
            ),
            render_section(
                "First-party rule implementation paths",
                diff(args.head, ["--name-status"], args.rules),
            ),
        ]
    )
    with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a", encoding="utf-8") as summary:
        summary.write("## Lint policy changes\n\n")
        if sections:
            summary.write("Inspect these changes in the pull request to review the effective lint policy.\n\n")
            summary.write(sections)
        else:
            summary.write("No lint policy changes detected.\n")


if __name__ == "__main__":
    main()
