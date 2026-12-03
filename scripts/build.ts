import * as esbuild from "esbuild"
import { execSync } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..")
const PROVIDERS_DIR = path.join(ROOT, "src", "providers")
const DIST_DIR = path.join(ROOT, "dist")

function detectGithubRepo(): string {
    if (process.env.SEANIME_GITHUB_REPO) {
        return process.env.SEANIME_GITHUB_REPO.trim().replace(/^\/+|\/+$/g, "")
    }
    try {
        const remote = execSync("git remote get-url origin", { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] })
            .toString()
            .trim()
        const m = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i)
        if (m) return m[1]
    } catch {}
    return ""
}

const githubRepo = detectGithubRepo()
const branch = process.env.SEANIME_GITHUB_BRANCH || "main"
const manifestBaseUrl = (
    process.env.SEANIME_MANIFEST_BASE_URL ||
    (githubRepo ? `https://raw.githubusercontent.com/${githubRepo}/${branch}/dist` : "")
).replace(/\/+$/, "")

fs.mkdirSync(DIST_DIR, { recursive: true })
for (const f of fs.readdirSync(DIST_DIR)) {
    if (f.startsWith("nonton-indo-") && (f.endsWith(".json") || f.endsWith(".js"))) {
        fs.unlinkSync(path.join(DIST_DIR, f))
    }
}

const providerDirs = fs
    .readdirSync(PROVIDERS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()

interface BuiltEntry {
    id: string
    name: string
    version: string
    lang: string
    description: string
    manifestURI: string
    manifestFile: string
    payloadFile: string
    sizeBytes: number
}

interface MarketplaceEntry {
    id: string
    name: string
    description: string
    version: string
    author: string
    manifestURI: string
    icon?: string
    type: string
    language: string
    lang: string
    website?: string
}

const catalog: BuiltEntry[] = []
const marketplace: MarketplaceEntry[] = []

for (const dir of providerDirs) {
    const providerPath = path.join(PROVIDERS_DIR, dir)
    const entryFile = path.join(providerPath, "provider.ts")
    const manifestFile = path.join(providerPath, "manifest.json")

    if (!fs.existsSync(entryFile) || !fs.existsSync(manifestFile)) {
        console.warn(`[skip] ${dir}: missing provider.ts or manifest.json`)
        continue
    }

    const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"))
    const id: string = manifest.id

    // Match Seanime's manifestSanityCheck limits
    if (!id || id.length < 3 || id.length > 40 || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id)) {
        throw new Error(`Invalid extension id "${id}" in ${manifestFile}`)
    }
    if (!manifest.name || manifest.name.length > 50) {
        throw new Error(`Extension name too long (>50 chars) in ${manifestFile}`)
    }
    if (!manifest.author || manifest.author.length > 25) {
        throw new Error(`Extension author "${manifest.author}" too long (>25 chars) in ${manifestFile}`)
    }

    const result = await esbuild.build({
        entryPoints: [entryFile],
        bundle: true,
        write: false,
        platform: "neutral",
        target: "es2018",
        format: "iife",
        globalName: "__ext",
        footer: {
            js: "var Provider = __ext.Provider;",
        },
        minifyWhitespace: false,
        minifySyntax: true,
        minifyIdentifiers: false,
        legalComments: "none",
    })

    const code = result.outputFiles[0].text.trim()

    const outJsPath = path.join(DIST_DIR, `${id}.js`)
    const outJsonPath = path.join(DIST_DIR, `${id}.json`)

    fs.writeFileSync(outJsPath, code + "\n", "utf8")

    const defaultBaseUrl: string = manifest.userConfig?.fields?.find((f: any) => f.name === "baseUrl")?.default || ""
    const domain = defaultBaseUrl.match(/^https?:\/\/([^/?#]+)/i)?.[1] || ""
    const localIconPath = path.join(ROOT, "icons", `${id}.png`)
    const hostedIcon =
        githubRepo && fs.existsSync(localIconPath)
            ? `https://raw.githubusercontent.com/${githubRepo}/${branch}/icons/${id}.png`
            : undefined
    const icon =
        manifest.icon ||
        hostedIcon ||
        (domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=128` : undefined)
    const manifestURI = manifestBaseUrl ? `${manifestBaseUrl}/${id}.json` : manifest.manifestURI || ""
    const website = githubRepo ? `https://github.com/${githubRepo}` : manifest.website

    const finalManifest: Record<string, any> = {
        ...manifest,
        language: "javascript",
        manifestURI,
        ...(icon ? { icon } : {}),
        ...(website ? { website } : {}),
        payload: code,
    }

    fs.writeFileSync(outJsonPath, JSON.stringify(finalManifest, null, 2) + "\n", "utf8")

    catalog.push({
        id,
        name: manifest.name,
        version: manifest.version,
        lang: manifest.lang,
        description: manifest.description,
        manifestURI,
        manifestFile: `dist/${id}.json`,
        payloadFile: `dist/${id}.js`,
        sizeBytes: Buffer.byteLength(code, "utf8"),
    })

    marketplace.push({
        id,
        name: manifest.name,
        description: manifest.description,
        version: manifest.version,
        author: manifest.author,
        manifestURI,
        ...(icon ? { icon } : {}),
        type: manifest.type,
        language: "javascript",
        lang: manifest.lang,
        ...(website ? { website } : {}),
    })

    console.log(`[built] ${id} (${manifest.name}) -> dist/${id}.json (${(code.length / 1024).toFixed(1)} KB)`)
}

fs.writeFileSync(path.join(DIST_DIR, "index.json"), JSON.stringify(catalog, null, 2) + "\n", "utf8")
fs.writeFileSync(path.join(ROOT, "marketplace.json"), JSON.stringify(marketplace, null, 2) + "\n", "utf8")
console.log(`\nBuilt ${catalog.length} Seanime extension(s) into dist/ and marketplace.json`)
if (manifestBaseUrl) {
    console.log(`Manifest base URL: ${manifestBaseUrl}`)
}
