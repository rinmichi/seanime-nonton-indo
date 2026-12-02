/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    cachedFetchText,
    decodeAstro,
    fixUrl,
    getBaseUrl,
    getSearchQueries,
    normalizeEpisodes,
    unescapeHtml,
} from "../../shared/utils"
import {
    ExtractedGroup,
    filterCandidatesForServer,
    pickEpisodeServer,
    resolveEmbedUrl,
} from "../../shared/extractors"

const DEFAULT_URL = "https://yunshanid.site"

export class Provider implements AnimeProvider {
    private baseUrl(): string {
        return getBaseUrl(DEFAULT_URL)
    }

    private headers(base: string, extra?: Record<string, string>): Record<string, string> {
        return {
            "User-Agent": BROWSER_UA,
            Referer: `${base}/`,
            ...(extra || {}),
        }
    }

    getSettings(): Settings {
        return {
            episodeServers: ["rubyvid", "okru", "dailymotion", "dtube", "gdrive"],
            supportsDub: false,
        }
    }

    private islands($: DocSelectionFunction, component: string): Record<string, any>[] {
        const out: Record<string, any>[] = []
        $(`astro-island[component-url*="${component}"]`).each((_, el) => {
            const rawProps = el.attr("props")
            if (!rawProps) return
            try {
                const decoded = decodeAstro(JSON.parse(unescapeHtml(rawProps)))
                if (decoded && typeof decoded === "object") {
                    out.push(decoded)
                }
            } catch {}
        })
        return out
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/ipa/search?q=${encodeURIComponent(q)}`, {
                    headers: this.headers(base, { Accept: "application/json" }),
                })
                if (!res.ok) continue
                const arr = await res.json()
                if (!Array.isArray(arr) || arr.length === 0) continue

                const results: SearchResult[] = []
                for (const o of arr) {
                    const id = String(o?.id || "").trim()
                    const title = String(o?.title || "").trim()
                    if (!id || !title) continue
                    const url = `${base}/synopsis/${id}`
                    results.push({ id, title, url, subOrDub: "sub" })
                }
                if (results.length > 0) return results
            } catch {}
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const numericId = id.match(/(\d+)/)?.[1] || id
        const synopsisUrl = `${base}/synopsis/${numericId}`

        const res = await fetch(synopsisUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`YunshanID failed to load synopsis (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        let epNumbers: number[] = []
        const grid = this.islands($, "EpisodeGrid")[0]
        if (grid && Array.isArray(grid.episodes)) {
            for (const ep of grid.episodes) {
                const n = parseInt(String(ep?.ep_number ?? ""), 10)
                if (!isNaN(n) && n > 0) epNumbers.push(n)
            }
        }

        if (epNumbers.length === 0) {
            $(`a[href^="/episode/${numericId}/"]`).each((_, a) => {
                const href = a.attr("href") || ""
                const n = parseInt(href.split("/").pop() || "", 10)
                if (!isNaN(n) && n > 0) epNumbers.push(n)
            })
        }

        const uniqueSorted = Array.from(new Set(epNumbers)).sort((a, b) => a - b)
        const raw: EpisodeDetails[] = uniqueSorted.map((n) => ({
            id: `${numericId}/${n}`,
            number: n,
            url: `${base}/episode/${numericId}/${n}`,
            title: `Episode ${n}`,
        }))

        if (raw.length === 0) {
            raw.push({
                id: `${numericId}/1`,
                number: 1,
                url: `${base}/episode/${numericId}/1`,
                title: "Episode 1",
            })
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url, base)
        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`YunshanID failed to load episode (${res.status})`)
        const $ = LoadDoc(res.text)

        const servers: { label: string; url: string }[] = []
        const watchClient = this.islands($, "WatchClient")[0]
        if (watchClient && Array.isArray(watchClient.servers)) {
            for (const s of watchClient.servers) {
                const embed = String(s?.embed_url || "").trim()
                if (embed) {
                    servers.push({ label: String(s?.name || "").trim(), url: embed })
                }
            }
        }

        if (servers.length === 0) {
            $("iframe[src]").each((_, iframe) => {
                const src = (iframe.attr("src") || "").trim()
                if (src) servers.push({ label: "", url: src })
            })
        }

        const seen = new Set<string>()
        const uniqueServers = servers.filter((s) => {
            if (seen.has(s.url)) return false
            seen.add(s.url)
            return true
        })

        const filtered = filterCandidatesForServer(uniqueServers, _server)
        if (filtered.length === 0) {
            throw new Error(`Server "${_server}" not available on this episode.`)
        }

        const groups = (
            await Promise.all(
                filtered.map((s) => resolveEmbedUrl(s.url, `${base}/`, { label: s.label })),
            )
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "rubyvid")
    }
}
