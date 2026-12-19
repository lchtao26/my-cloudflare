#!/usr/bin/env python3
"""Check the map and build a local, self-contained reader evidence album."""
import argparse
import base64
from collections import Counter
from html import escape
import json
from pathlib import Path
import re

SKILL = Path(__file__).resolve().parents[1]
FEATURES = SKILL / "features"
STATUS = {"live": "实测通过", "simulated": "模拟通过", "failed": "验证失败", "unverified": "尚未验证"}


def read_map():
    index = (FEATURES / "README.md").read_text()
    links = re.findall(r"^\|\s+\[([^\]]+)\]\(([\w-]+)\.md\)", index, re.M)
    names = [name for _, name in links]
    files = {p.stem for p in FEATURES.glob("*.md") if p.name != "README.md"}
    if not files or len(names) != len(files) or set(names) != files:
        raise ValueError(f"Check index duplicates or missing files: {names}, {sorted(files)}")
    for doc in SKILL.rglob("*.md"):
        for target in re.findall(r"\]\(([^)#]+\.md)\)", doc.read_text()):
            if not (doc.parent / target).is_file():
                raise ValueError(f"{doc.name}: missing {target}")
    groups = {}
    owners = {}
    for title, name in links:
        text = (FEATURES / (name + ".md")).read_text()
        headings = re.findall("^## (.+)$", text, re.M)
        if len(headings) != 4 or headings[:2] != ["Sub-features", "How to get to it (user POV)"] or not headings[2].startswith("Driving it with ") or headings[3] != "Gotchas":
            raise ValueError(f"{name}: invalid feature headings {headings}")
        bullets = re.findall(r"^- (.+)$", text.split("## How to get")[0], re.M)
        if not bullets:
            raise ValueError(f"{name}: missing sub-features")
        groups[name] = title
        for bullet in bullets:
            match = re.match(r"`([a-z][a-z0-9-]*)` ", bullet)
            if not match or match[1] in owners:
                raise ValueError(f"{name}: missing or duplicate check ID in {bullet}")
            owners[match[1]] = name
    return groups, owners


def file_in(root, name):
    path = (root / name).resolve()
    if root not in path.parents or not path.is_file() or not path.stat().st_size:
        raise ValueError(f"Missing or unsafe evidence path: {name}")
    return path


def report(root, groups, owners):
    claims = json.loads((root / "claims.json").read_text())
    by_feature = {key: [] for key in groups}
    seen = set()
    images = {}
    total = 0
    for row in claims:
        check, state = row["id"], row["status"]
        if check not in owners or state not in STATUS or not row["detail"].strip():
            raise ValueError(f"Invalid claim for {check}: {state}")
        seen.add(check)
        if row.get("proof"):
            file_in(root, row["proof"])
        elif state != "unverified" and not row.get("frames"):
            raise ValueError(f"{check} needs a transcript or screenshots")
        for frame in row.get("frames", []):
            png = file_in(root, frame["path"]).read_bytes()
            if not png.startswith(b"\x89PNG\r\n\x1a\n") or png[-8:-4] != b"IEND":
                raise ValueError(f"Invalid PNG: {frame['path']}")
            frame["image"] = images.setdefault(png, len(images))
            total += 1
        by_feature[owners[check]].append(row)
    missing = owners.keys() - seen
    if missing:
        raise ValueError(f"Record results or explicit gaps for {sorted(missing)}")
    parts = [(SKILL / "scripts/album.html").read_text(), f"<p>{len(groups)} 个功能 · {len(owners)} 个检查项 · {total} 张截图 · {len(claims)} 条记录</p><nav>"]
    for name, title in groups.items():
        parts.append(f'<a href="#{name}">{escape(title)}</a>')
    parts.append('</nav><div class="filters"><button aria-pressed="true" data-state="">全部记录</button>')
    counts = Counter(row["status"] for row in claims)
    for key, label in STATUS.items():
        parts.append(f'<button aria-pressed="false" data-state="{key}">{label} · {counts[key]}</button>')
    parts.append("</div>")
    for name, title in groups.items():
        parts.append(f'<section id="{name}"><h2>{escape(title)}</h2>')
        for row in by_feature[name]:
            state = row["status"]
            proof = escape(row.get("proof", ""))
            parts.append(f'<article data-result="{state}"><small>{STATUS[state]} · {row["id"]}</small><p>{escape(row["detail"])}</p><code>{proof}</code>')
            if row.get("frames"):
                parts.append('<div class="frames">')
                for frame in row["frames"]:
                    title = escape(frame["title"])
                    desc = escape(frame.get("action", ""))
                    parts.append(f'<figure><button data-img="{frame["image"]}"><img loading="lazy" alt="{title}"></button><figcaption><b>{title}</b>{desc}</figcaption></figure>')
                parts.append("</div>")
            parts.append("</article>")
        parts.append("</section>")
    data = ["data:image/png;base64," + base64.b64encode(png).decode() for png in images]
    parts.append('<script type="application/json" id="pictures">' + json.dumps(data) + "</script></main></body></html>")
    (root / "report.html").write_text("\n".join(parts))
    print(f"{total} frames, claims by result: {dict(counts)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", type=Path, help="Folder containing claims.json and local evidence")
    args = parser.parse_args()
    groups, owners = read_map()
    print(f"{len(groups)} features, {len(owners)} sub-features")
    if args.evidence:
        report(args.evidence.resolve(), groups, owners)
