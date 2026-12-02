import * as fs from "node:fs"
import * as path from "node:path"
import * as vm from "node:vm"
import { createSeanimeGlobals } from "./seanime-shim"

const ROOT = path.resolve(import.meta.dir, "..")
const DIST_DIR = path.join(ROOT, "dist")

const DEFAULT_QUERIES: Record<string, string> = {
    "nonton-indo-animeindo": "one piece",
    "nonton-indo-anichin": "soul land",
    "nonton-indo-ca3d": "soul land",
    "nonton-indo-donghub": "renegade immortal",
    "nonton-indo-kuramanime": "naruto",
    "nonton-indo-nimegami": "one piece",
    "nonton-indo-otakudesu": "one piece",
    "nonton-indo-sokuja": "one piece",
    "nonton-indo-yunshanid": "soul land",
    "nonton-indo-animasu": "naruto",
    "nonton-indo-kuronime": "one piece",
    "nonton-indo-oploverz": "one piece",
    "nonton-indo-hanime": "overflow",
    "nonton-indo-nekopoi": "overflow",
}

interface TestResult {
    id: string
    name: string
    query: string
    searchCount: number
    firstResult?: string
    episodeCount: number
    firstEpisode?: string
    serverUsed?: string
    videoSourceCount: number
    sampleSource?: string
    error?: string
    ms: number
}

async function testProvider(id: string, customQuery?: string): Promise<TestResult> {
    const t0 = Date.now()
    const manifestPath = path.join(DIST_DIR, `${id}.json`)
    if (!fs.existsSync(manifestPath)) {
        throw new Error(`Manifest not found: ${manifestPath}. Run 'bun run build' first.`)
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    const userPrefs: Record<string, string> = {}
    if (manifest.userConfig?.fields) {
        for (const f of manifest.userConfig.fields) {
            if (f.name && f.default) userPrefs[f.name] = f.default
        }
    }

    const sandbox = createSeanimeGlobals({ userPrefs })
    const context = vm.createContext(sandbox)
    vm.runInContext(manifest.payload, context, { filename: `${id}.js` })
    const provider = vm.runInContext("new Provider()", context)

    const query = customQuery || DEFAULT_QUERIES[id] || "naruto"
    const res: TestResult = {
        id,
        name: manifest.name,
        query,
        searchCount: 0,
        episodeCount: 0,
        videoSourceCount: 0,
        ms: 0,
    }

    try {
        const settings = provider.getSettings()
        if (!settings || !Array.isArray(settings.episodeServers) || settings.episodeServers.length === 0) {
            throw new Error("Invalid getSettings() result")
        }

        const searchResults = await provider.search({
            query,
            dub: false,
            media: {
                id: 1,
                romajiTitle: query,
                englishTitle: query,
                synonyms: [],
                isAdult: id.includes("hanime") || id.includes("nekopoi"),
            },
        })
        res.searchCount = searchResults.length
        if (searchResults.length === 0) {
            res.error = "search() returned 0 results"
            res.ms = Date.now() - t0
            return res
        }

        const picked = searchResults[0]
        res.firstResult = `${picked.title} (${picked.id})`

        const episodes = await provider.findEpisodes(picked.id)
        res.episodeCount = episodes.length
        if (episodes.length === 0) {
            res.error = "findEpisodes() returned 0 episodes"
            res.ms = Date.now() - t0
            return res
        }

        // Simulate Seanime's getProviderEpisodeServers: loop through ALL configured episodeServers
        const epCandidates = episodes.length > 1 ? [episodes[episodes.length - 1], episodes[0]] : [episodes[0]]
        let lastErr = ""
        for (const ep of epCandidates) {
            res.firstEpisode = `#${ep.number} ${ep.title || ""} (${ep.id})`
            const workingServers: string[] = []
            let totalSources = 0
            let firstSample = ""
            for (const srv of settings.episodeServers) {
                try {
                    const serverRes = await provider.findEpisodeServer(ep, srv)
                    if (serverRes?.videoSources?.length > 0) {
                        workingServers.push(`${serverRes.server}(${serverRes.videoSources.length})`)
                        totalSources += serverRes.videoSources.length
                        if (!firstSample) {
                            const first = serverRes.videoSources[0]
                            firstSample = `[${first.type}] ${first.quality} -> ${first.url.slice(0, 80)}`
                        }
                    }
                } catch (e: any) {
                    lastErr = e?.message || String(e)
                }
            }
            if (totalSources > 0) {
                res.serverUsed = workingServers.join(", ")
                res.videoSourceCount = totalSources
                res.sampleSource = firstSample
                lastErr = ""
                break
            }
        }
        if (res.videoSourceCount === 0) {
            res.error = lastErr || "findEpisodeServer() returned 0 videoSources"
        }
    } catch (err: any) {
        res.error = err?.message || String(err)
    }

    res.ms = Date.now() - t0
    return res
}

const args = process.argv.slice(2)
let targets: string[] = []
let customQuery: string | undefined

for (let i = 0; i < args.length; i++) {
    if (args[i] === "--query" && args[i + 1]) {
        customQuery = args[++i]
    } else {
        targets.push(args[i])
    }
}

if (targets.length === 0) {
    const catalog = JSON.parse(fs.readFileSync(path.join(DIST_DIR, "index.json"), "utf8"))
    targets = catalog.map((c: any) => c.id)
} else {
    targets = targets.map((t) => (t.startsWith("nonton-indo-") ? t : `nonton-indo-${t.toLowerCase()}`))
}

console.log(`Testing ${targets.length} provider(s)...\n`)
const results: TestResult[] = []

for (const id of targets) {
    const r = await testProvider(id, customQuery)
    results.push(r)
    const status = r.videoSourceCount > 0 ? "PASS" : r.episodeCount > 0 ? "PARTIAL" : r.searchCount > 0 ? "SEARCH_ONLY" : "FAIL"
    console.log(`[${status}] ${r.name} (${r.id}) [${r.ms}ms]`)
    console.log(`  query="${r.query}" -> search=${r.searchCount}${r.firstResult ? ` | ${r.firstResult}` : ""}`)
    if (r.episodeCount > 0) {
        console.log(`  episodes=${r.episodeCount} | ${r.firstEpisode}`)
    }
    if (r.videoSourceCount > 0) {
        console.log(`  server=${r.serverUsed} | sources=${r.videoSourceCount} | ${r.sampleSource}`)
    }
    if (r.error) {
        console.log(`  note: ${r.error}`)
    }
}

const passed = results.filter((r) => r.videoSourceCount > 0).length
console.log(`\nSummary: ${passed}/${results.length} providers returned playable video sources.`)
