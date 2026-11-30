# mq-charts

MingfeiQ 的图表组件：把 [shadcn/ui Chart](https://ui.shadcn.com/charts)（基于 Recharts）打包成一个可以嵌入页面的脚本。`brand/scripts` 生成的 HTML、PDF、PPT 都用它画图表。

- 源码：`src/mq-charts.tsx`（各种图表类型和挂载逻辑）、`src/components/ui/chart.tsx`（shadcn 官方组件，未修改）。
- 产物：`dist/mq-charts.js` 和 `dist/mq-charts.css`，已提交到仓库，平时生成文档不需要 Node。
- 颜色：运行时从页面上的 `--mq-*` 变量（`brand/tokens/tokens.css`）读取，所以改品牌色或切换配色变体时，**不用重新打包**。

只有改了图表代码，才需要重新打包：

```bash
cd brand/charts && npm ci && npm run build
```

在任意页面中使用：

```html
<link rel="stylesheet" href="brand/tokens/tokens.css">
<link rel="stylesheet" href="brand/charts/dist/mq-charts.css">
<div data-mq-chart style="height:320px"><script type="application/json">
  {"type":"bar","categories":["Q1","Q2"],"series":[{"name":"营收","values":[12,18]}],"highlight":"last"}
</script></div>
<script src="brand/charts/dist/mq-charts.js"></script>
```

图表放在 `data-theme="dark"` 的容器里时，会自动换成深色配色。
