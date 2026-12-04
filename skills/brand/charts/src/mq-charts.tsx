/**
 * MingfeiQ chart bundle: every chart is a shadcn/ui chart block from ui.shadcn.com/charts
 * (a <Card> around a <ChartContainer>), coloured with the brand tokens.
 *
 * Host page contract
 *   - load tokens/tokens.css (provides the --mq-* colours and fonts)
 *   - load dist/mq-charts.css + dist/mq-charts.js
 *   - add <div data-mq-chart style="height:320px"><script type="application/json">{spec}</script></div>
 *     The card fills that box; its font-size sets the type size (the card text is in em).
 *   Charts mount on DOMContentLoaded; window.MQ_CHARTS_READY becomes true once every chart has drawn
 *   or failed. Failures (bad spec, render error, nothing drawn within 5 s) are listed in
 *   window.MQ_CHARTS_ERRORS, and the Python builders stop on them, so a broken chart never ships.
 *   Set window.MQ_STATIC = true before loading to disable animation (PDF / PNG export).
 *
 * Spec (shared by PPT, HTML and PDF outputs)
 *   type: "bar" | "line" | "area" | "pie" | "radar"
 *   categories: string[]                 x-axis labels, or pie slice names
 *   series: { name: string, values: number[] }[]
 *   card?: { title?, description? }     CardHeader text
 *   source?: string                      CardFooter text, shown as 来源：<source>
 *   figure?: string                      CardFooter figure number in mono, e.g. 图 2 (set by the report builder)
 *   stacked?, horizontal? (bar), labels? (value labels), unit? ("%"), yAxis? (show value axis)
 *   highlight?: "last" | number          single-series bar: emphasise one bar, mute the rest
 *   threshold?: { value, label? }        a dashed reference line across the value axis (bar, line, area);
 *                                        a single-series bar chart with no highlight mutes the bars below it
 *   note?: { at: "last" | number, text } the one annotation of the finding, on series 1's value at `at`;
 *                                        on a single-series bar chart it also highlights that bar
 *   conclusion?: string                  report figures: the band at the bottom of the panel
 *   donut? (pie, default true), center?: { value, label } (donut centre text)
 *
 * Each chart type follows the official block named next to it, prop for prop. The deliberate
 * differences, all because categories here are Chinese labels, not three-letter month names, and
 * the same card is printed in PDF and PPT:
 *   - no tickFormatter slice; horizontal bars size the category axis to the longest label (margin
 *     left 0, not -20), and line/area widen the side margins to half of it and keep the first and
 *     last tick (interval="preserveStartEnd"), so no label is cut
 *   - label and centre-text sizes follow the card's font size instead of fixed px
 *   - the plot fills the card instead of a fixed aspect ratio; pie slice strokes use the card colour
 *   - area charts are not stacked (chart-area-gradient stacks its two series; stacking would change
 *     what the reader compares)
 *   - several series always get a legend, since PDF and PPT have no tooltip
 *   - in a report (spec.figure is set) the card is a figure (guidelines.md, 配图框架): the card's header
 *     becomes a centred title on a tint canvas, the chart sits on a white panel with the conclusion band,
 *     and the footer is the figure caption. Decks keep the block's card, since a slide has its own title.
 *   - threshold and note use Recharts' ReferenceLine and ReferenceDot, which the blocks don't show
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
  ReferenceDot,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts"

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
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
  card?: { title?: string; description?: string }
  source?: string
  figure?: string
  stacked?: boolean
  horizontal?: boolean
  labels?: boolean
  unit?: string
  yAxis?: boolean
  highlight?: "last" | number
  threshold?: { value: number; label?: string }
  note?: { at: "last" | number; text: string }
  conclusion?: string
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

/** In a report: the same frame as figures.py draws, so charts and SVG figures read as one set. */
function FigureCard({ spec, children }: { spec: ChartSpec; children: React.ReactNode }) {
  const { title, description } = spec.card ?? {}
  return (
    <Card className="mq-figure-card h-full gap-0 py-0 text-[1em]">
      <div className="mq-fig-canvas flex min-h-0 flex-1 flex-col px-[1.35em] pb-[1.35em]">
        {title || description ? (
          <div className="flex flex-col items-center gap-[0.15em] pt-[0.95em] pb-[0.8em] text-center">
            {title && <div className="mq-fig-title text-[1.8em] leading-tight font-bold text-foreground">{title}</div>}
            {description && <div className="text-foreground">{description}</div>}
          </div>
        ) : (
          <div className="pt-[1.35em]" />
        )}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[0.9em] bg-card">
          <div className="min-h-0 flex-1 p-[1.2em]">{children}</div>
          {spec.conclusion && (
            <div className="mq-fig-band px-[1em] py-[0.75em] text-center text-[1.15em] leading-snug font-semibold text-foreground">
              {spec.conclusion}
            </div>
          )}
        </div>
      </div>
      {(spec.source || spec.figure) && (
        <div className="border-t px-[1.15em] py-[0.75em] text-[0.85em] leading-snug text-muted-foreground">
          {spec.figure && <span className="mr-[0.8em] font-mono font-medium text-foreground">{spec.figure}</span>}
          {spec.source && <>来源：{spec.source}</>}
        </div>
      )}
    </Card>
  )
}

/** The block's <Card>: header from spec.card, footer from spec.figure and spec.source, the chart in between. */
function ChartCard({ spec, children }: { spec: ChartSpec; children: React.ReactNode }) {
  if (spec.figure) return <FigureCard spec={spec}>{children}</FigureCard>
  const round = spec.type === "pie" || spec.type === "radar"  // centred header, as in the pie/radar blocks
  const { title, description } = spec.card ?? {}
  return (
    <Card className="h-full gap-[1em] py-[1em] text-[1em] [--card-spacing:1.15em]">
      {(title || description) && (
        <CardHeader className={round ? "items-center text-center" : undefined}>
          {title && <CardTitle className="text-[1.15em]">{title}</CardTitle>}
          {description && <CardDescription className="text-[0.9em]">{description}</CardDescription>}
        </CardHeader>
      )}
      <CardContent className="min-h-0 flex-1">{children}</CardContent>
      {(spec.source || spec.figure) && (
        <CardFooter className={`flex-col gap-[0.5em] py-[0.8em] text-[0.85em] ${round ? "items-center" : "items-start"}`}>
          <div className="leading-none text-muted-foreground">
            {spec.figure && <span className="mr-[0.8em] font-mono font-medium text-foreground">{spec.figure}</span>}
            {spec.source && <>来源：{spec.source}</>}
          </div>
        </CardFooter>
      )}
    </Card>
  )
}

/** Display width of the longest category in px: CJK glyphs count as one em, the rest as 0.6. */
function labelWidth(categories: string[], px: number) {
  const em = Math.max(...categories.map((c) => Array.from(c).reduce((n, ch) => n + (/[\u2e80-\uffff]/.test(ch) ? 1 : 0.6), 0)))
  return Math.ceil(em * px)
}

type Box = { x?: number; y?: number; width?: number; height?: number }

/** The note's text beside its point: right of a horizontal bar, else above it, anchored away from the plot's edges. */
function NoteLabel({ viewBox, text, place, gap }: { viewBox?: Box; text: string; place: "right" | "start" | "middle" | "end"; gap: number }) {
  const { x = 0, y = 0, width = 0, height = 0 } = viewBox ?? {}
  if (place === "right") {
    return (
      <text x={x + width + gap} y={y + height / 2} dominantBaseline="middle" className="mq-note">
        {text}
      </text>
    )
  }
  return (
    <text x={x + width / 2} y={y - gap} textAnchor={place} className="mq-note">
      {text}
    </text>
  )
}

/** The threshold line and the note, as children of a cartesian chart. `horizontal`: values run along x. */
function annotations(spec: ChartSpec, data: Record<string, string | number>[], horizontal: boolean, dot: boolean, labelGap: number) {
  const out: React.ReactNode[] = []
  const th = spec.threshold
  if (th) {
    const at = horizontal ? { x: th.value } : { y: th.value }
    out.push(
      <ReferenceLine
        key="threshold"
        {...at}
        stroke="var(--foreground)"
        strokeDasharray="4 4"
        ifOverflow="extendDomain"
        label={th.label ? { value: th.label, position: horizontal ? "top" : "right", className: "mq-ref fill-foreground" } : undefined}
      />
    )
  }
  const note = spec.note
  if (note) {
    const i = note.at === "last" ? data.length - 1 : note.at
    const cat = data[i].category
    const v = data[i].s0
    const at = horizontal ? { x: v, y: cat } : { x: cat, y: v }
    const third = data.length / 3
    const place = horizontal ? "right" : i < third ? "start" : i >= data.length - third ? "end" : "middle"
    out.push(
      <ReferenceDot
        key="note"
        {...at}
        r={dot ? 6 : 0}
        fill="var(--mq-primary)"
        stroke="var(--card)"
        strokeWidth={2}
        ifOverflow="extendDomain"
        label={<NoteLabel text={note.text} place={place} gap={labelGap} />}
      />
    )
  }
  return out
}

function MQChart({ spec, fontPx }: { spec: ChartSpec; fontPx: number }) {
  const animate = !window.MQ_STATIC && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  const { config, data, keys } = useSeries(spec)
  const uid = React.useId().replace(/:/g, "")
  const multi = keys.length > 1
  const fmt = (v: unknown) => (v == null ? "" : `${v}${spec.unit ?? ""}`)
  const fill = "aspect-auto h-full w-full"
  const legend = multi ? <ChartLegend content={<ChartLegendContent />} /> : null
  const side = Math.max(12, labelWidth(spec.categories, fontPx) / 2 + 4)
  // a threshold label sits right of the plot (left of nothing); value labels and notes need room past the bar ends
  const thRoom = spec.threshold?.label ? labelWidth([spec.threshold.label], fontPx) + 10 : 0
  const valueRoom = labelWidth(spec.series.flatMap((s) => s.values.map((v) => fmt(v))), fontPx) + 8
  const valueAxis = spec.yAxis ? (
    <YAxis tickLine={false} axisLine={false} tickMargin={8} width={44} tickFormatter={fmt} />
  ) : null

  if (spec.type === "bar") {
    // chart-bar-default / -label / -multiple / -stacked / -horizontal; highlight colours cells like chart-bar-mixed
    const mark = spec.highlight ?? spec.note?.at
    const hi = mark === "last" ? data.length - 1 : typeof mark === "number" ? mark : null
    const horizontal = !!spec.horizontal
    const noteRoom = spec.note ? labelWidth([spec.note.text], fontPx) + 12 : 0
    const noteGap = spec.labels ? valueRoom + 8 : 10
    const corner = horizontal ? 5 : multi ? 4 : 8
    const stackRadius = (j: number): number | [number, number, number, number] => {
      if (j === keys.length - 1) return horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]
      if (j === 0) return horizontal ? [4, 0, 0, 4] : [0, 0, 4, 4]
      return 0
    }
    return (
      <ChartContainer config={config} className={fill}>
        <BarChart
          accessibilityLayer
          data={data}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={
            horizontal
              ? { left: 0, right: (spec.labels ? Math.max(40, valueRoom) : 0) + (spec.note ? noteRoom + noteGap - 8 : 0), top: spec.threshold?.label ? 22 : 0 }
              : { top: spec.note ? 20 + fontPx * 1.6 : spec.labels ? 20 : 5, right: thRoom || 5 }
          }
        >
          {!horizontal && <CartesianGrid vertical={false} />}
          {horizontal ? (
            <>
              <XAxis type="number" hide />
              <YAxis
                dataKey="category"
                type="category"
                tickLine={false}
                tickMargin={10}
                axisLine={false}
                width={labelWidth(spec.categories, fontPx) + 22}
              />
            </>
          ) : (
            <>
              <XAxis dataKey="category" tickLine={false} tickMargin={10} axisLine={false} />
              {valueAxis}
            </>
          )}
          <ChartTooltip
            cursor={false}
            content={<ChartTooltipContent hideLabel={!multi || spec.stacked} indicator={multi && !spec.stacked ? "dashed" : "dot"} />}
          />
          {legend}
          {annotations(spec, data, horizontal, false, horizontal ? noteGap : spec.labels ? 30 : 10)}
          {keys.map((k, j) => (
            <Bar
              key={k}
              dataKey={k}
              fill={`var(--color-${k})`}
              radius={spec.stacked ? stackRadius(j) : corner}
              stackId={spec.stacked ? "a" : undefined}
              isAnimationActive={animate}
            >
              {hi !== null && !multi &&
                data.map((_, i) => <Cell key={i} fill={i === hi ? `var(--color-${k})` : "var(--chart-muted)"} />)}
              {hi === null && !multi && spec.threshold &&
                spec.series[0].values.map((v, i) => (
                  <Cell key={i} fill={v >= spec.threshold!.value ? `var(--color-${k})` : "var(--chart-muted)"} />
                ))}
              {spec.labels && (!spec.stacked || j === keys.length - 1) && (
                <LabelList
                  dataKey={k}
                  position={horizontal ? "right" : "top"}
                  offset={horizontal ? 8 : 12}
                  className="fill-foreground"
                  formatter={fmt}
                />
              )}
            </Bar>
          ))}
        </BarChart>
      </ChartContainer>
    )
  }

  if (spec.type === "line") {
    // single series: chart-line-dots (+ chart-line-label); several: chart-line-multiple
    return (
      <ChartContainer config={config} className={fill}>
        <LineChart
          accessibilityLayer
          data={data}
          margin={{ top: spec.note ? 20 + fontPx * 1.6 : spec.labels ? 20 : 5, left: side, right: side + thRoom }}
        >
          <CartesianGrid vertical={false} />
          <XAxis dataKey="category" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" />
          {valueAxis}
          <ChartTooltip
            cursor={false}
            content={<ChartTooltipContent hideLabel={!multi} indicator={spec.labels && !multi ? "line" : "dot"} />}
          />
          {legend}
          {annotations(spec, data, false, true, spec.labels ? 30 : 16)}
          {keys.map((k, j) => (
            <Line
              key={k}
              dataKey={k}
              type={multi ? "monotone" : "natural"}
              stroke={`var(--color-${k})`}
              strokeWidth={2}
              dot={multi ? false : { fill: `var(--color-${k})` }}
              activeDot={{ r: 6 }}
              isAnimationActive={animate}
            >
              {spec.labels && j === 0 && (
                <LabelList position="top" offset={12} className="fill-foreground" formatter={fmt} />
              )}
            </Line>
          ))}
        </LineChart>
      </ChartContainer>
    )
  }

  if (spec.type === "area") {
    // chart-area-gradient
    return (
      <ChartContainer config={config} className={fill}>
        <AreaChart accessibilityLayer data={data} margin={{ top: spec.note ? 20 + fontPx * 1.6 : 5, left: side, right: side + thRoom }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="category" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" />
          {valueAxis}
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
          {legend}
          {annotations(spec, data, false, true, 12)}
          <defs>
            {keys.map((k) => (
              <linearGradient key={k} id={`${uid}-${k}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={`var(--color-${k})`} stopOpacity={0.8} />
                <stop offset="95%" stopColor={`var(--color-${k})`} stopOpacity={0.1} />
              </linearGradient>
            ))}
          </defs>
          {keys.map((k) => (
            <Area
              key={k}
              dataKey={k}
              type="natural"
              fill={`url(#${uid}-${k})`}
              fillOpacity={0.4}
              stroke={`var(--color-${k})`}
              isAnimationActive={animate}
            />
          ))}
        </AreaChart>
      </ChartContainer>
    )
  }

  if (spec.type === "pie") {
    // donut: chart-pie-donut-text; legend: chart-pie-legend
    const s = spec.series[0]
    const pieConfig: ChartConfig = { value: { label: s.name } }
    const pieData = spec.categories.map((name, i) => {
      pieConfig[`c${i}`] = { label: name, color: color(i) }
      return { key: `c${i}`, value: s.values[i], fill: `var(--color-c${i})` }
    })
    const donut = spec.donut ?? true
    return (
      <ChartContainer config={pieConfig} className={fill}>
        <PieChart>
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="key" />} />
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="key"
            innerRadius={donut ? "48%" : 0}
            strokeWidth={5}
            stroke="var(--card)"
            isAnimationActive={animate}
          >
            {donut && spec.center && (
              <Label
                content={({ viewBox }) => {
                  if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                    const { cx = 0, cy = 0 } = viewBox
                    return (
                      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle">
                        <tspan x={cx} y={cy} className="fill-foreground text-[2.5em] font-bold">
                          {spec.center!.value}
                        </tspan>
                        {spec.center!.label && (
                          <tspan x={cx} y={cy + fontPx * 2.8} className="fill-muted-foreground">
                            {spec.center!.label}
                          </tspan>
                        )}
                      </text>
                    )
                  }
                  return null
                }}
              />
            )}
          </Pie>
          <ChartLegend
            content={<ChartLegendContent nameKey="key" />}
            className="-translate-y-2 flex-wrap gap-2 *:basis-1/4 *:justify-center"
          />
        </PieChart>
      </ChartContainer>
    )
  }

  if (spec.type === "radar") {
    // single series: chart-radar-dots; several: chart-radar-multiple + chart-radar-legend
    return (
      <ChartContainer config={config} className={fill}>
        <RadarChart data={data}>
          <ChartTooltip cursor={false} content={<ChartTooltipContent indicator={multi ? "line" : "dot"} />} />
          <PolarAngleAxis dataKey="category" />
          <PolarGrid />
          {legend}
          {keys.map((k, j) => (
            <Radar
              key={k}
              dataKey={k}
              fill={`var(--color-${k})`}
              fillOpacity={j === 0 ? 0.6 : undefined}
              dot={multi ? undefined : { r: 4, fillOpacity: 1 }}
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
      <ChartCard spec={s}>
        <MQChart spec={s} fontPx={parseFloat(getComputedStyle(el).fontSize) * 0.85} />
      </ChartCard>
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
