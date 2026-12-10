---
title: 品牌色[[对比度]]检查
subtitle: 哪些颜色可以用来写字，哪些只能用于图形
author: Magic
date: 2026.11
footer: 品牌色对比度检查
sources: true
toc: true
---

# 检查方法

<p class="lead">这份报告检查 Magic 的品牌色在浅色和深色背景上的文字对比度，用来决定每个颜色能不能写字。</p>

对比度按 WCAG 2.1 的相对亮度公式计算，范围从 1:1 到 21:1。正文文字要求不低于 4.5:1；18 pt 以上的大字，或 14 pt 以上的粗体，要求不低于 3:1。下面所有数值都由 `tokens.json` 里的色值直接算出，改了颜色，重新构建这份报告，数值会跟着更新。[W3C 正文对比度标准][wcag]

<div class="stats">
<div><b>{{contrast:color.brand.primary|#FFFFFF}}:1</b><span>主色 {{color.brand.primary}} 对白底</span></div>
<div><b>{{contrast:color.light.muted|color.light.bg}}:1</b><span>次要文字 {{color.light.muted}} 对浅色背景</span></div>
<div><b>{{contrast:color.brand.accent|#FFFFFF}}:1</b><span>强调色 {{color.brand.accent}} 对白底</span></div>
</div>

# 检查结果

<p class="lead">结果分三部分：六个图表色对白底，主色的十级色阶，以及深色页面上的三种文字颜色。</p>

## 图表色对白底

图中的 4.5:1 阈值线标出了正文文字所需的对比度。对同一色组，先检查实际背景，再决定哪些颜色可作文字。

```chart
{"chart": "hbar",
 "categories": ["第一色", "第二色", "第三色", "第四色", "第五色", "第六色"],
 "series": [{"name": "对白底的对比度", "values": [{{contrast:color.chart.0|#FFFFFF}}, {{contrast:color.chart.1|#FFFFFF}}, {{contrast:color.chart.2|#FFFFFF}}, {{contrast:color.chart.3|#FFFFFF}}, {{contrast:color.chart.4|#FFFFFF}}, {{contrast:color.chart.5|#FFFFFF}}]}],
 "labels": true, "threshold": {"value": 4.5, "label": "正文 4.5:1"},
 "card": {"title": "主色对白底的对比度为 {{contrast:color.brand.primary|#FFFFFF}}:1", "description": "六个图表色对白底的对比度"},
 "source": "按 WCAG 2.1 的相对亮度公式计算"}
```

## 主色色阶

主色色阶从 50 到 900 逐级加深。500 对白底的对比度为 {{contrast:color.primary-scale.500|#FFFFFF}}:1，图中的阈值线对应正文要求。较浅色阶用于表头和提示框。

```chart
{"chart": "line", "categories": ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900"],
 "series": [{"name": "对白底的对比度", "values": [{{contrast:color.primary-scale.50|#FFFFFF}}, {{contrast:color.primary-scale.100|#FFFFFF}}, {{contrast:color.primary-scale.200|#FFFFFF}}, {{contrast:color.primary-scale.300|#FFFFFF}}, {{contrast:color.primary-scale.400|#FFFFFF}}, {{contrast:color.primary-scale.500|#FFFFFF}}, {{contrast:color.primary-scale.600|#FFFFFF}}, {{contrast:color.primary-scale.700|#FFFFFF}}, {{contrast:color.primary-scale.800|#FFFFFF}}, {{contrast:color.primary-scale.900|#FFFFFF}}]}],
 "yAxis": true, "threshold": {"value": 4.5, "label": "正文 4.5:1"},
 "note": {"at": 5, "text": "500 是品牌主色"},
 "card": {"title": "500 级对白底的对比度为 {{contrast:color.primary-scale.500|#FFFFFF}}:1", "description": "色阶 50 到 900 对白底的对比度"},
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

> **结论** 浅色页面上写小字只用正文色、次要文字色和主色；深色页面上用表里的三个颜色。其余颜色只用于图形。

# 怎么用到文档里

PPT、HTML 和 PDF 都从同一份 token 取色，所以只要按上面的结论选颜色，三种格式的效果是一致的。图表写在标记为 `chart` 的代码块里。`card.title` 写这张图的结论，`threshold` 画阈值线，`note` 在重点上写一句标注。上面的柱状图去掉四个类别以后是这样：

```json
{"chart": "hbar",
 "categories": ["第一色", "第二色"],
 "series": [{"name": "对白底的对比度", "values": [{{contrast:color.chart.0|#FFFFFF}}, {{contrast:color.chart.1|#FFFFFF}}]}],
 "labels": true, "threshold": {"value": 4.5, "label": "正文 4.5:1"},
 "card": {"title": "第一色对白底的对比度为 {{contrast:color.chart.0|#FFFFFF}}:1"}}
```

改品牌色时，先改 `tokens.json`，再运行 `build_all.sh`。这份报告和品牌规范里的数值会一起更新。

[wcag]: https://www.w3.org/TR/WCAG21/#contrast-minimum "W3C · WCAG 2.1 正文最低对比度"
