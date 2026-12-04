---
title: 品牌色[[对比度]]检查
subtitle: 哪些颜色可以用来写字，哪些只能用于图形
author: MingfeiQ
date: 2026.11
footer: 品牌色对比度检查
---

# 检查方法

<p class="lead">这份报告检查 MingfeiQ 的品牌色在浅色和深色背景上的文字对比度，用来决定每个颜色能不能写字。</p>

对比度按 WCAG 2.1 的相对亮度公式计算，范围从 1:1 到 21:1。正文文字要求不低于 4.5:1；18 pt 以上的大字，或 14 pt 以上的粗体，要求不低于 3:1。下面所有数值都由 `tokens.json` 里的色值直接算出，改了颜色，重新构建这份报告，数值会跟着更新。

<div class="stats">
<div><b>{{contrast:color.brand.primary|#FFFFFF}}:1</b><span>松烟 {{color.brand.primary}} 对白底</span></div>
<div><b>{{contrast:color.light.muted|color.light.bg}}:1</b><span>次要文字 {{color.light.muted}} 对浅色背景</span></div>
<div><b>{{contrast:color.brand.accent|#FFFFFF}}:1</b><span>暗金 {{color.brand.accent}} 对白底</span></div>
</div>

# 检查结果

<p class="lead">结果分三部分：六个图表色对白底，主色的十级色阶，以及深色页面上的三种文字颜色。</p>

## 图表色对白底

六个图表色里，松烟最深，对比度最高。灰绿、暗金、赭红和灰低于 4.5:1，不能写正文；暗金低于 3:1，大字也不能用。

```chart
{"chart": "hbar",
 "categories": ["松烟", "灰绿", "暗金", "蓝", "赭红", "灰"],
 "series": [{"name": "对白底的对比度", "values": [{{contrast:color.chart.0|#FFFFFF}}, {{contrast:color.chart.1|#FFFFFF}}, {{contrast:color.chart.2|#FFFFFF}}, {{contrast:color.chart.3|#FFFFFF}}, {{contrast:color.chart.4|#FFFFFF}}, {{contrast:color.chart.5|#FFFFFF}}]}],
 "labels": true, "threshold": {"value": 4.5, "label": "正文 4.5:1"},
 "card": {"title": "只有松烟和蓝能在白底上写正文", "description": "六个图表色对白底的对比度"},
 "source": "按 WCAG 2.1 的相对亮度公式计算"}
```

## 主色色阶

主色色阶从 50 到 900 逐级加深。400 是 {{contrast:color.primary-scale.400|#FFFFFF}}:1，是可以写小字的最浅一级；50 到 300 只用作底色，比如表头和提示框。

```chart
{"chart": "line", "categories": ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900"],
 "series": [{"name": "对白底的对比度", "values": [{{contrast:color.primary-scale.50|#FFFFFF}}, {{contrast:color.primary-scale.100|#FFFFFF}}, {{contrast:color.primary-scale.200|#FFFFFF}}, {{contrast:color.primary-scale.300|#FFFFFF}}, {{contrast:color.primary-scale.400|#FFFFFF}}, {{contrast:color.primary-scale.500|#FFFFFF}}, {{contrast:color.primary-scale.600|#FFFFFF}}, {{contrast:color.primary-scale.700|#FFFFFF}}, {{contrast:color.primary-scale.800|#FFFFFF}}, {{contrast:color.primary-scale.900|#FFFFFF}}]}],
 "yAxis": true, "threshold": {"value": 4.5, "label": "正文 4.5:1"},
 "note": {"at": 4, "text": "400 是第一个过线的"},
 "card": {"title": "主色色阶从 400 起能写小字", "description": "色阶 50 到 900 对白底的对比度"},
 "conclusion": "50 到 300 只用作底色，比如表头和提示框",
 "source": "按 WCAG 2.1 的相对亮度公式计算"}
```

## 深色背景

深色页面的背景是 {{color.dark.bg}}。主色在这里太暗，所以换成提亮后的 {{color.dark.primary}}。

| 文字 | 色值 | 对比度 | 用法 |
|---|---|---:|---|
| 正文 | {{color.dark.fg}} | {{contrast:color.dark.fg|color.dark.bg}} | 所有文字 |
| 次要文字 | {{color.dark.muted}} | {{contrast:color.dark.muted|color.dark.bg}} | 注释、页码 |
| 品牌色 | {{color.dark.primary}} | {{contrast:color.dark.primary|color.dark.bg}} | 强调、大数字 |

> **结论** 浅色页面上写小字只用正文色、次要文字色和松烟；深色页面上用表里的三个颜色。其余颜色只用于图形。

# 怎么用到文档里

PPT、HTML 和 PDF 都从同一份 token 取色，所以只要按上面的结论选颜色，三种格式的效果是一致的。图表写在标记为 `chart` 的代码块里。`card.title` 写这张图的结论，`threshold` 画阈值线，`note` 在重点上写一句标注。上面的柱状图去掉四个类别以后是这样：

```json
{"chart": "hbar",
 "categories": ["松烟", "灰绿"],
 "series": [{"name": "对白底的对比度", "values": [9.6, 3.6]}],
 "labels": true, "threshold": {"value": 4.5, "label": "正文 4.5:1"},
 "card": {"title": "只有松烟能在白底上写正文"}}
```

改品牌色时，先改 `tokens.json`，再运行 `build_all.sh`。这份报告和品牌规范里的数值会一起更新。
