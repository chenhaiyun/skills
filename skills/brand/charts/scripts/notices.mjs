// Writes dist/THIRD_PARTY_NOTICES.txt: the licence text of every package bundled into dist/.
// Run by `npm run build`, so the notices always match the bundle. Node 18+, no packages.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

// what src/ imports at runtime, plus Tailwind, whose generated CSS is in mq-charts.css
const ROOTS = ["react", "react-dom", "recharts", "cn", "tailwindcss"]
const seen = new Map()

// Node's resolution walk, done by hand: some packages' "exports" hide package.json from require.resolve
function packageDir(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name)
    if (existsSync(join(candidate, "package.json"))) return candidate
    if (dirname(dir) === dir) throw new Error(`notices: cannot find ${name} from ${from}`)
  }
}

function visit(name, from) {
  const dir = packageDir(name, from)
  if (seen.has(dir)) return
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f))
  if (!file) throw new Error(`notices: ${pkg.name} has no licence file`)
  seen.set(dir, { name: pkg.name, version: pkg.version, license: pkg.license, text: readFileSync(join(dir, file), "utf8").trim() })
  for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir)
}
ROOTS.forEach((r) => visit(r, process.cwd()))

const entries = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
const shadcn = `shadcn/ui chart and card components (src/components/ui/chart.tsx, card.tsx), MIT\n\nMIT License\n\nCopyright (c) 2023 shadcn\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`
const body = [
  "Third-party software bundled in mq-charts.js and mq-charts.css",
  "",
  ...entries.map((e) => `- ${e.name} ${e.version} (${e.license})`),
  "- shadcn/ui chart and card components (MIT)",
  "",
  ...entries.map((e) => `${"=".repeat(72)}\n${e.name} ${e.version} (${e.license})\n${"=".repeat(72)}\n\n${e.text}\n`),
  `${"=".repeat(72)}\n${shadcn}\n`,
].join("\n")
writeFileSync("dist/THIRD_PARTY_NOTICES.txt", body)
console.log(`notices: ${entries.length + 1} packages -> dist/THIRD_PARTY_NOTICES.txt`)
