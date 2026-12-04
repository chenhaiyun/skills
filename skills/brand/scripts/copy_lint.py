"""Chinese copy lint: counts the tells that make a document read as model-written.

Rules follow taste-skill's copy layer (copy-tells.md, copy-voice.md), adapted to Chinese business writing:
facts instead of adjectives, each device used once, nothing invented, no labels that explain the page.

  python scripts/copy_lint.py FILE [FILE...]      .md report, .json deck spec, or .html output

FAIL  fix it: banned words and stock lines, residue and placeholders, sample notes, a device used past
      twice its budget plus one (a tic). `mq.py` stops on these unless run with --allow-copy.
WARN  over budget or a weak spot: fix it, or keep it on purpose.
Exit 1 when any FAIL.
"""
from __future__ import annotations

import html as html_mod
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

# ------------------------------------------------------------------ word lists
BANNED = [  # stand-ins for a fact: replace with the number, the mechanism or the name
    "赋能", "抓手", "闭环", "底层逻辑", "颗粒度", "打通", "全链路", "全方位", "一站式", "无缝", "极致",
    "颠覆", "革命性", "重塑", "引领", "助力", "赛道", "深耕", "矩阵", "新范式", "范式转移", "数智化",
    "降本增效", "提质增效", "释放潜力", "释放价值", "开启新篇章", "未来已来", "前所未有", "里程碑式",
    "划时代", "顶级", "世界级", "行业领先", "领先的", "一流的", "卓越", "全面升级", "智慧赋能",
    "沉淀", "打造", "心智", "护城河", "飞轮", "组合拳", "破圈", "出圈", "爆款", "硬核",
]
STOCK = [  # whole stock lines
    r"在当今[^。，]{0,12}(时代|世界|环境)", r"随着[^。，]{0,16}的(快速|飞速|迅猛)发展", r"不仅[^。]{1,30}更",
    r"让[^。，]{1,12}成为可能", r"一起[^。，]{0,10}(吧|起来)", r"携手[^。，]{0,8}(共创|共赢|未来)",
    r"开启[^。，]{0,8}(之旅|新时代|新篇章)", r"助力[^。，]{0,10}(发展|增长|转型)", r"(真正|切实)(落地|用起来)",
    r"答案(是|就是)[:：]", r"值得一提的是", r"毋庸置疑", r"众所周知", r"总而言之", r"综上所述",
]
VIRTUE = ["专业", "用心", "匠心", "真诚", "靠谱", "有温度", "温度", "优雅", "高端", "极简", "克制", "简单易用",
          "高效", "贴心", "精心", "严谨", "值得信赖", "信赖"]
RESIDUE = [r"\[NEED\]", r"\bTODO\b", r"lorem ipsum", r"\{\{(?!\s*(?:color|font|type|layout|contrast|var)[.:])[^}]+\}\}", r"待补充", r"待定", r"XXX", r"此处填写",
           r"当然[!！，]", r"希望(这|以上)[^。]{0,6}(有帮助|对你有用)"]
SAMPLE = [r"示例数据", r"仅供参考", r"（示例）", r"\(示例\)", r"虚构", r"样例数据", r"演示数据"]
PROCESS = [r"本(节|章|页|部分)(将|会)?(介绍|展示|说明)", r"下面(我们|将)", r"以下(是|为)[^。]{0,8}(几|三|四|五)",
           r"如下(所示|图所示)", r"接下来(我们|让我们)"]
SLOGAN_END = [r"一起", r"携手", r"共创", r"未来", r"更好", r"美好", r"无限可能"]


@dataclass
class Copy:
    headings: list[str] = field(default_factory=list)
    text: list[str] = field(default_factory=list)  # every readable string incl. headings
    eyebrows: list[str] = field(default_factory=list)
    accented: list[str] = field(default_factory=list)  # [[...]] highlights outside the cover title
    stats_blocks: int = 0
    closing: list[str] = field(default_factory=list)


# ------------------------------------------------------------------ readers
def svg_copy(f: Path, c: Copy) -> None:
    """The words a figure drawn with figures.Figure prints: its title is a heading, the rest is text."""
    svg = f.read_text(encoding="utf-8")
    if 'data-mq-frame="1"' not in svg:
        return
    texts = [html_mod.unescape(re.sub(r"<[^>]+>", "", t)) for t in re.findall(r"<text\b[^>]*>(.*?)</text>", svg, re.S)]
    if texts:
        c.headings.append(texts[0])
        c.text += texts


def read_md(src: str, base: Path | None = None) -> Copy:
    c = Copy()
    body = src
    if src.startswith("---"):
        end = src.find("\n---", 3)
        fm, body = src[3:end], src[end + 4:]
        for line in fm.splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                v = v.strip()
                if k.strip() in ("title", "subtitle"):
                    c.headings.append(v) if k.strip() == "title" else None
                    c.text.append(v)
                if k.strip() == "kicker":
                    c.eyebrows.append(v)
    for block in re.findall(r"```chart\n(.*?)```", body, flags=re.S):  # a chart's card and source are copy
        try:  # token placeholders are not JSON yet; any number stands in for them
            chart_copy(json.loads(re.sub(r"\{\{[^{}]*\}\}", "0", block)), c)
        except (ValueError, AttributeError):
            pass  # report.py stops on a chart block that is not valid JSON
    body = re.sub(r"```.*?```", " ", body, flags=re.S)  # code and chart specs are not copy
    if base is not None:  # the text inside figures drawn with figures.Figure is copy too
        for src_ in re.findall(r"!\[[^\]]*\]\(([^)\s]+\.svg)\)", body):
            f = base / src_
            if f.is_file():
                svg_copy(f, c)
    c.stats_blocks = len(re.findall(r'class="stats"', body))
    for line in body.splitlines():
        s = re.sub(r"<[^>]+>", " ", line)
        s = re.sub(r"\{[^}]*data-kicker[^}]*\}", "", s)
        m = re.match(r"^(#{1,4})\s+(.*)", s)
        if m:
            c.headings.append(m.group(2).strip())
        s = s.lstrip("#>-*0123456789. |").strip()
        if s:
            c.text.append(html_mod.unescape(s))
    return c


def chart_copy(spec: dict, c: Copy) -> None:
    """The text a chart card prints (slides and ```chart blocks): its title is a heading."""
    card = spec.get("card") if isinstance(spec.get("card"), dict) else {}
    if card.get("title"):
        c.headings.append(str(card["title"]))
    c.text += [str(v) for v in card.values()]
    if spec.get("source"):
        c.text.append(f"来源：{spec['source']}")
    for v in (spec.get("conclusion"), (spec.get("note") or {}).get("text") if isinstance(spec.get("note"), dict) else None,
              (spec.get("threshold") or {}).get("label") if isinstance(spec.get("threshold"), dict) else None):
        if isinstance(v, str) and v:
            c.text.append(v)


def read_deck(spec: dict) -> Copy:
    c = Copy()
    c.text += [str(spec[k]) for k in ("title", "footer") if spec.get(k)]
    for sd in spec.get("slides", []):
        if sd.get("type") != "cover":
            c.accented += [str(sd[k]) for k in ("title", "quote") if "[[" in str(sd.get(k, ""))]
        for key in ("title", "label", "quote", "value", "number"):
            if sd.get(key):
                c.text.append(str(sd[key]))
        if sd.get("title"):
            c.headings.append(str(sd["title"]))
        if sd.get("kicker"):
            c.eyebrows.append(sd["kicker"])
        for key in ("subtitle", "text", "by", "panel_text", "author", "date"):
            if sd.get(key):
                c.text.append(str(sd[key]))
        c.text += [str(x) for x in sd.get("contacts", []) + sd.get("columns", []) + sd.get("categories", [])]
        c.text += [str(cell) for row in sd.get("rows", []) for cell in row]
        c.text += [str(ser.get("name", "")) for ser in sd.get("series", []) if isinstance(ser, dict)]
        if sd.get("center"):
            c.text += [str(sd["center"].get(k, "")) for k in ("value", "label")]
        for it in sd.get("items", []) + sd.get("bullets", []):
            c.text += [it] if isinstance(it, str) else [it.get("title", ""), it.get("text", "")]
        for cd in sd.get("cards", []):
            c.headings.append(cd.get("title", ""))
            c.text += [cd.get("label", ""), cd.get("title", ""), cd.get("text", "")]
        if sd.get("note"):
            c.text.append(sd["note"].get("text", ""))
            if sd["note"].get("kicker"):
                c.eyebrows.append(sd["note"]["kicker"])
        if sd.get("takeaway"):
            c.text += [str(sd["takeaway"].get(k, "")) for k in ("value", "label", "text")]
        chart_copy(sd, c)
        if sd.get("type") == "closing":
            c.closing += [sd.get("title", ""), sd.get("subtitle", "")]
    c.text = [re.sub(r"\[\[|\]\]", "", t) for t in c.text if t]
    c.headings = [re.sub(r"\[\[|\]\]", "", t) for t in c.headings if t]
    return c


def read_html(src: str) -> Copy:
    c = Copy()
    src = re.sub(r"<(script|style|svg|pre|code)[^>]*>.*?</\1>", " ", src, flags=re.S | re.I)
    c.stats_blocks = len(re.findall(r'class="stats"', src))
    for m in re.finditer(r"<h[1-4][^>]*>(.*?)</h[1-4]>", src, flags=re.S):
        c.headings.append(html_mod.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip())
    c.eyebrows = [html_mod.unescape(re.sub(r"<[^>]+>", "", m)) for m in
                  re.findall(r'class="(?:k|kicker)"[^>]*>(.*?)</div>', src, flags=re.S)]
    txt = html_mod.unescape(re.sub(r"<[^>]+>", "\n", src))
    c.text = [t.strip() for t in txt.splitlines() if t.strip()]
    return c


# ------------------------------------------------------------------ checks
@dataclass
class Finding:
    level: str
    id: str
    msg: str
    hits: list[str]


def lint(c: Copy) -> list[Finding]:
    out: list[Finding] = []
    # words inside quotes or code are mentioned, not used (e.g. a rule that quotes a banned word)
    c.text = [re.sub(r"“[^”]*”|「[^」]*」|`[^`]*`", " ", t) for t in c.text]
    allt = "\n".join(c.text)

    def hits_for(patterns, text=allt, regex=True):
        found = []
        # word lists match as one longest-first alternation, so "值得信赖" is not also counted as "信赖"
        pats = patterns if regex else ["|".join(sorted(map(re.escape, patterns), key=len, reverse=True))]
        for p in pats:
            for m in re.finditer(p, text):
                line = next((t for t in c.text if m.group(0) in t), m.group(0))
                found.append(f"{m.group(0)}  ← {line[:48]}")
        return found

    def add(level, id_, msg, hits):
        if hits:
            out.append(Finding(level, id_, msg, hits))

    add("FAIL", "slop-word", "空泛的套话词：换成具体的数字、做法或名称", hits_for(BANNED, regex=False))
    add("FAIL", "stock-line", "模板句：删掉，或改成一句只对这件事成立的话", hits_for(STOCK))
    add("FAIL", "residue", "占位符或对话残留", hits_for(RESIDUE))
    add("FAIL", "sample-note", "样例标注：要么换成有来源的真实数据，要么不放这张图表或数字", hits_for(SAMPLE))
    add("WARN", "process-talk", "文档在介绍自己：直接说内容", hits_for(PROCESS))
    add("WARN", "exclaim", "感叹号", hits_for([r"[!！](?!\[)"]))

    virtue = hits_for(VIRTUE, regex=False)
    add("FAIL" if len(virtue) > 2 else "WARN", "virtue", "自夸的形容词：用事实或一个具体限制来代替", virtue)

    contrast = hits_for([r"不是[^。，；]{1,20}[，,]?\s*而是", r"而非", r"与其[^。]{1,20}不如", r"并非"])
    if len(contrast) > 2:
        add("FAIL" if len(contrast) >= 5 else "WARN", "contrast", f"“不是…而是…”类对比句共 {len(contrast)} 处（预算 2）：只写正面的事实", contrast)

    dash = hits_for([r"——", r"—"])
    if len(dash) > 2:
        add("WARN", "em-dash", f"破折号 {len(dash)} 处：改用逗号、冒号或括号", dash)

    # heading shapes
    two_frag = [h for h in c.headings if re.fullmatch(r"[^，。：:]{2,12}[，。][^，。：:]{2,12}[。]?", h)]
    if len(two_frag) > 1:
        add("FAIL" if len(two_frag) >= 3 else "WARN", "two-fragment", f"两段式标题 {len(two_frag)} 个（预算 1）：改成一句完整的结论或直接的名称", two_frag)
    reveal = [h for h in c.headings if re.search(r"(：|(?<!\d):(?!\d)|？|\?).+", h) and not re.match(r"^\d", h)]
    if len(reveal) > 1:
        add("WARN", "colon-reveal", f"冒号或问答揭晓式标题 {len(reveal)} 个（预算 1）：直接写出结论", reveal)
    number_pair = [h for h in c.headings if re.search(r"[一二三四五六七八九十\d]+\s*[个种项步大][^，]{0,6}[，,][一二三四五六七八九十\d]+\s*[个种项步]", h)]
    add("WARN", "number-pair", "数字对仗标题（“三个阶段，一个目标”）：说清这一节讲什么", number_pair)

    # eyebrows
    upper = [e for e in c.eyebrows if re.fullmatch(r"[A-Z0-9 ·/&\-]{3,}", e.strip())]
    if len(c.eyebrows) > 3:
        add("WARN", "eyebrows", f"眉题 {len(c.eyebrows)} 个（预算 2-3）：标题已经说清时不需要眉题", c.eyebrows)
    add("WARN", "eyebrow-caps", "全大写英文眉题：改成中文或删掉", upper)

    add("WARN", "heading-accent", "封面以外的标题里给一个词上色（[[…]]）：标题整句同色，强调放在正文或数字里", c.accented)

    if c.stats_blocks:
        add("WARN", "stat-strip", "数据条：只放有来源的事实，否则把数字写进它要证明的句子里", [f"{c.stats_blocks} 处 .stats"])

    unsourced = hits_for([r"\d+(\.\d+)?\s*%"])
    if unsourced and "来源" not in allt and "计算" not in allt:
        add("WARN", "proof-figure", "有百分比但全文没有来源：注明来源或计算方法", unsourced[:6])

    slogan = [t for t in c.closing if any(w in t for w in SLOGAN_END)]
    add("WARN", "slogan", "结尾页的口号：结尾放联系方式或下一步，不放口号", slogan)

    no_urls = re.sub(r"https?://\S+|\]\([^)]*\)", " ", allt)  # links to real sites are fine
    domains = hits_for([r"[a-z0-9-]+\.(?:com|cn|net|io)\b", r"[\w.]+@[\w.]+\.\w+"], text=no_urls)
    add("WARN", "contact", "网址或邮箱：确认是真实的联系方式，不要编", domains)
    return out


def lint_file(path: Path) -> list[Finding]:
    sys.path.insert(0, str(Path(__file__).parent))
    from brandlib import token_placeholders

    src = path.read_text(encoding="utf-8")
    if path.suffix in (".json", ".md"):
        src = token_placeholders(src)  # lint the words the reader will see
    if path.suffix == ".json":
        c = read_deck(json.loads(src))
    elif path.suffix in (".html", ".htm"):
        c = read_html(src)
    else:
        c = read_md(src, path.parent)
    return lint(c)


def report(path: Path, findings: list[Finding]) -> str:
    fails = sum(f.level == "FAIL" for f in findings)
    lines = [f"== {path}  {fails} FAIL, {len(findings) - fails} WARN"]
    for f in findings:
        lines.append(f"  {f.level} {f.id:14s} {f.msg}")
        for h in f.hits[:5]:
            lines.append(f"       - {h}")
        if len(f.hits) > 5:
            lines.append(f"       … 共 {len(f.hits)} 处")
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    worst = 0
    for a in argv:
        p = Path(a)
        fs = lint_file(p)
        print(report(p, fs))
        if any(f.level == "FAIL" for f in fs):
            worst = 1
    return worst


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
