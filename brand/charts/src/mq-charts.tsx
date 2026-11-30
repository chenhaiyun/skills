/**
 * MingfeiQ chart bundle: renders brand charts with shadcn/ui <Chart> (Recharts).
 *
 * Host page contract
 *   - load brand/tokens/tokens.css (provides the --mq-* colours and fonts)
 *   - load dist/mq-charts.css + dist/mq-charts.js
 *   - add <div data-mq-chart style="height:320px"><script type="application/json">{spec}</script></div>
 *   Charts mount on DOMContentLoaded; window.MQ_CHARTS_READY becomes true once every chart has drawn
 *   or failed. Failures (bad spec, render error, nothing drawn within 5 s) are listed in
 *   window.MQ_CHARTS_ERRORS, and the Python builders stop on them, so a broken chart never ships.
 *   Set window.MQ_STATIC = true before loading to disable animation (PDF / PNG export).
 *
 * Spec (shared by PPT, HTML and PDF outputs)
 *   type: "bar" | "line" | "area" | "pie" | "radar"
 *   categories: string[]                 x-axis labels, or pie slice names
 *   series: { name: string, values: number[] }[]
 *   stacked?, horizontal? (bar), labels? (value labels), unit? ("%"), yAxis? (show value axis)
 *   highlight?: "last" | number          single-series bar: emphasise one bar, mute the rest
 *   donut? (pie, default true), center?: { value, label } (donut centre text)
 */
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  XAxis,
  YAxis,
} from "recharts"

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import "./index.css"

export type ChartSpec = {
  type: "bar" | "line" | "area" | "pie" | "radar"
  categories: string[]
  series: { name: string; values: number[] }[]
  stacked?: boolean
  horizontal?: boolean
  labels?: boolean
  unit?: string
  yAxis?: boolean
  highlight?: "last" | number
  donut?: boolean
  center?: { value: string; label?: string }
}

declare global {
  interface Window {
    MQ_STATIC?: boolean
    MQ_CHARTS_READY?: boolean
    MQ_CHARTS_ERRORS?: string[]
    MQCharts?: typeof api
  }
}

const color = (i: number) => `var(--chart-${(i % 6) + 1})`

function useSeries(spec: ChartSpec) {
  return React.useMemo(() => {
    const config: ChartConfig = {}
    spec.series.forEach((s, j) => {
      config[`s${j}`] = { label: s.name, color: color(j) }
    })
    const data = spec.categories.map((category, i) => {
      const row: Record<string, string | number> = { category }
      spec.series.forEach((s, j) => {
        row[`s${j}`] = s.values[i]
      })
      return row
    })
    return { config, data, keys: spec.series.map((_, j) => `s${j}`) }
  }, [spec])
}

function MQChart({ spec }: { spec: ChartSpec }) {
  const animate = !window.MQ_STATIC && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  const { config, data, keys } = useSeries(spec)
  const uid = React.useId().replace(/:/g, "")
  const multi = keys.length > 1
  const fmt = (v: unknown) => (v == null ? "" : `${v}${spec.unit ?? ""}`)
  const containerClass = "aspect-auto h-full w-full"
  const legend = multi ? <ChartLegend content={<ChartLegendContent />} /> : null
  const valueAxis = spec.yAxis ? (
    <YAxis tickLine={false} axisLine={false} tickMargin={8} width={44} tickFormatter={fmt} />
  ) : null

  if (spec.type === "bar") {
    const hi =
      spec.highlight === "last" ? data.length - 1 : typeof spec.highlight === "number" ? spec.highlight : null
    const horizontal = !!spec.horizontal
    return (
      <ChartContainer config={config} className={containerClass}>
        <BarChart
          accessibilityLayer
          data={data}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={{ top: spec.labels && !horizontal ? 24 : 8, right: spec.labels && horizontal ? 48 : 8, left: 0, bottom: 0 }}
        >
          <CartesianGrid vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" hide />
              <YAxis dataKey="category" type="category" tickLine={false} axisLine={false} tickMargin={10} width={88} />
            </>
          ) : (
            <>
              <XAxis dataKey="category" tickLine={false} axisLine={false} tickMargin={10} interval="preserveStartEnd" />
              {valueAxis}
            </>
          )}
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel={!multi} />} />
          {legend}
          {keys.map((k, j) => {
            const last = j === keys.length - 1
            const radius: number | [number, number, number, number] = spec.stacked
              ? last
                ? horizontal ? [0, 6, 6, 0] : [6, 6, 0, 0]
                : 0
              : 6
            return (
              <Bar
                key={k}
                dataKey={k}
                fill={`var(--color-${k})`}
                radius={radius}
                stackId={spec.stacked ? "a" : undefined}
                isAnimationActive={animate}
              >
                {hi !== null && !multi &&
                  data.map((_, i) => <Cell key={i} fill={i === hi ? `var(--color-${k})` : "var(--chart-muted)"} />)}
                {spec.labels && (!spec.stacked || last) && (
                  <LabelList
                    dataKey={k}
                    position={horizontal ? "right" : "top"}
                    offset={8}
                    className="fill-foreground"
                    formatter={fmt}
                  />
                )}
              </Bar>
            )
          })}
        </BarChart>
      </ChartContainer>
    )
  }

  if (spec.type === "line" || spec.type === "area") {
    const Chart = spec.type === "line" ? LineChart : AreaChart
    return (
      <ChartContainer config={config} className={containerClass}>
        <Chart accessibilityLayer data={data} margin={{ top: spec.labels ? 24 : 8, left: 12, right: 12, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="category" tickLine={false} axisLine={false} tickMargin={10} interval="preserveStartEnd" />
          {valueAxis}
          <ChartTooltip cursor={false} content={<ChartTooltipContent indicator={spec.type === "line" ? "line" : "dot"} />} />
          {legend}
          {spec.type === "area" && (
            <defs>
              {keys.map((k) => (
                <linearGradient key={k} id={`${uid}-${k}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={`var(--color-${k})`} stopOpacity={0.7} />
                  <stop offset="95%" stopColor={`var(--color-${k})`} stopOpacity={0.08} />
                </linearGradient>
              ))}
            </defs>
          )}
          {keys.map((k, j) =>
            spec.type === "line" ? (
              <Line
                key={k}
                dataKey={k}
                type="monotone"
                stroke={`var(--color-${k})`}
                strokeWidth={2.5}
                dot={{ fill: `var(--color-${k})`, r: 3.5 }}
                activeDot={{ r: 6 }}
                isAnimationActive={animate}
              >
                {spec.labels && j === 0 && (
                  <LabelList position="top" offset={10} className="fill-foreground" formatter={fmt} />
                )}
              </Line>
            ) : (
              <Area
                key={k}
                dataKey={k}
                type="monotone"
                fill={`url(#${uid}-${k})`}
                stroke={`var(--color-${k})`}
                strokeWidth={2}
                stackId={spec.stacked ? "a" : undefined}
                isAnimationActive={animate}
              />
            )
          )}
        </Chart>
      </ChartContainer>
    )
  }

  if (spec.type === "pie") {
    const s = spec.series[0]
    const pieConfig: ChartConfig = { value: { label: s.name } }
    const pieData = spec.categories.map((name, i) => {
      pieConfig[`c${i}`] = { label: name, color: color(i) }
      return { key: `c${i}`, value: s.values[i], fill: `var(--color-c${i})` }
    })
    const donut = spec.donut ?? true
    return (
      <ChartContainer config={pieConfig} className={containerClass}>
        <PieChart>
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="key" />} />
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="key"
            innerRadius={donut ? "58%" : 0}
            outerRadius="88%"
            strokeWidth={3}
            stroke="var(--background)"
            isAnimationActive={animate}
          >
            {donut && spec.center && (
              <Label
                content={({ viewBox }) => {
                  if (!viewBox || !("cx" in viewBox)) return null
                  const { cx, cy } = viewBox as { cx: number; cy: number }
                  return (
                    <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle">
                      <tspan x={cx} y={cy - 4} className="fill-foreground text-[2.2em] font-bold">
                        {spec.center!.value}
                      </tspan>
                      {spec.center!.label && (
                        <tspan x={cx} y={cy + 22} className="fill-muted-foreground">
                          {spec.center!.label}
                        </tspan>
                      )}
                    </text>
                  )
                }}
              />
            )}
          </Pie>
          <ChartLegend content={<ChartLegendContent nameKey="key" />} className="flex-wrap gap-2" />
        </PieChart>
      </ChartContainer>
    )
  }

  if (spec.type === "radar") {
    return (
      <ChartContainer config={config} className={containerClass}>
        <RadarChart data={data} outerRadius="72%">
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
          <PolarAngleAxis dataKey="category" />
          <PolarGrid />
          {legend}
          {keys.map((k, j) => (
            <Radar
              key={k}
              dataKey={k}
              fill={`var(--color-${k})`}
              fillOpacity={j === 0 ? 0.55 : 0.25}
              stroke={`var(--color-${k})`}
              strokeWidth={2}
              isAnimationActive={animate}
            />
          ))}
        </RadarChart>
      </ChartContainer>
    )
  }

  throw new Error(`unknown chart type "${String((spec as ChartSpec).type)}"`)
}

// ------------------------------------------------------------------ mounting
const roots = new WeakMap<HTMLElement, Root>()

function readSpec(el: HTMLElement): ChartSpec {
  const raw = el.dataset.mqChart || el.querySelector('script[type="application/json"]')?.textContent || "{}"
  return JSON.parse(raw)
}

// ------------------------------------------------------------------ failures are reported, never drawn over
const failed = new WeakSet<HTMLElement>()

function fail(el: HTMLElement, message: string) {
  if (failed.has(el)) return
  failed.add(el)
  const all = Array.from(document.querySelectorAll("[data-mq-chart]"))
  ;(window.MQ_CHARTS_ERRORS ??= []).push(`chart ${all.indexOf(el) + 1}: ${message}`)
}

class Boundary extends React.Component<{ el: HTMLElement; children: React.ReactNode }, { error: string | null }> {
  state = { error: null as string | null }
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
  componentDidCatch(e: unknown) {
    fail(this.props.el, e instanceof Error ? e.message : String(e))
  }
  render() {
    return this.state.error ? <div role="alert" className="text-destructive">图表无法绘制：{this.state.error}</div> : this.props.children
  }
}

function mount(el: HTMLElement, spec?: ChartSpec) {
  const s = spec ?? readSpec(el)
  el.classList.add("mq-chart")
  let root = roots.get(el)
  if (!root) {
    el.replaceChildren()
    root = createRoot(el)
    roots.set(el, root)
  }
  root.render(
    <Boundary el={el}>
      <MQChart spec={s} />
    </Boundary>
  )
}

function mountAll(scope: ParentNode = document): Promise<void> {
  window.MQ_CHARTS_READY = false
  window.MQ_CHARTS_ERRORS = []
  const els = Array.from(scope.querySelectorAll<HTMLElement>("[data-mq-chart]"))
  els.forEach((el) => {
    try {
      mount(el)
    } catch (e) {
      fail(el, e instanceof Error ? e.message : String(e))  // unreadable spec JSON
    }
  })
  const start = performance.now()
  const settled = (el: HTMLElement) => failed.has(el) || el.querySelector("svg.recharts-surface")
  return new Promise((resolve) => {
    const check = () => {
      const timedOut = performance.now() - start > 5000
      if (timedOut) els.filter((el) => !settled(el)).forEach((el) => fail(el, "nothing drawn within 5 s"))
      if (timedOut || els.every(settled)) {
        // one more frame so labels and legends settle
        requestAnimationFrame(() => {
          window.MQ_CHARTS_READY = true
          resolve()
        })
      } else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  })
}

const api = { mount, mountAll }
window.MQCharts = api

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void mountAll())
} else {
  void mountAll()
}
