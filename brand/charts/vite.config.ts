import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

// Tailwind registers --tw-ring-offset-color with a literal #fff default. The charts draw no ring
// offsets, so the bundle carries `transparent` instead and every colour stays a brand token.
const BANNER = "/*! MingfeiQ charts (MIT). Bundles React, Recharts and others; licences in THIRD_PARTY_NOTICES.txt */"

function brandLiterals(): Plugin {
  return {
    name: "mq-brand-literals",
    apply: "build",
    writeBundle(options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === "chunk" && file.fileName.endsWith(".js")) {
          // minification drops the bundled packages' licence comments; point at the full texts instead
          const path = resolve(options.dir ?? "dist", file.fileName)
          writeFileSync(path, `${BANNER}\n${readFileSync(path, "utf8")}`)
          continue
        }
        if (file.type !== "asset" || !file.fileName.endsWith(".css")) continue
        const path = resolve(options.dir ?? "dist", file.fileName)
        const css = readFileSync(path, "utf8")
          .replace(/--tw-ring-offset-color:#fff/g, "--tw-ring-offset-color:transparent")
          .replace(/(@property --tw-ring-offset-color\{[^}]*initial-value:)#fff/g, "$1transparent")
        if (/ring-offset-color:#fff|initial-value:#fff/.test(css))
          throw new Error(`mq-brand-literals: Tailwind's #fff ring default is still in ${file.fileName}; update the pattern`)
        writeFileSync(path, css)
      }
    },
  }
}

// `npm run build` produces the embeddable bundle dist/mq-charts.{js,css}
// used by brand/scripts (HTML, PDF and PPT outputs).
export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), brandLiterals()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  define: command === "build" ? { "process.env.NODE_ENV": JSON.stringify("production") } : {},
  build: {
    outDir: "dist",
    emptyOutDir: true,
    cssCodeSplit: false,
    minify: true,
    lib: {
      entry: resolve(import.meta.dirname, "src/mq-charts.tsx"),
      name: "MQCharts",
      formats: ["iife"],
      fileName: () => "mq-charts.js",
      cssFileName: "mq-charts",
    },

  },
}))
