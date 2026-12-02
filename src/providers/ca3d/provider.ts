/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    cachedFetchText,
    fixUrl,
    getBaseUrl,
    getSearchQueries,
    normalizeEpisodes,
    unflattenDevalue,
} from "../../shared/utils"
import {
    ExtractedGroup,
    filterCandidatesForServer,
    pickEpisodeServer,
    resolveEmbedUrl,
} from "../../shared/extractors"

const DEFAULT_URL = "https://ca3d.site"

export class Provider implements AnimeProvider {
    private baseUrl(): string {
        return getBaseUrl(DEFAULT_URL)
    }

    private headers(base: string): Record<string, string> {
        return {
            "User-Agent": BROWSER_UA,
            Referer: `${base}/`,
        }
    }

    getSettings(): Settings {
        return {
            episodeServers: ["rubyvid", "okru", "dailymotion", "dtube", "gdrive"],
            supportsDub: false,
        }
    }

    private async routeData(path: string): Promise<Record<string, any>[]> {
        const base = this.baseUrl()
        const res = await cachedFetchText(`${base}${path}/__data.json`, this.headers(base))
        if (!res.ok) return []
        const text = res.text
        const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0)
        if (!firstLine) return []
        const root = JSON.parse(firstLine)
        const nodes: any[] = Array.isArray(root?.nodes) ? root.nodes : []
        const out: Record<string, any>[] = []
        for (const node of nodes) {
            if (Array.isArray(node?.data)) {
                const hydrated = unflattenDevalue(node.data)
                if (hydrated && typeof hydrated === "object" && !Array.isArray(hydrated)) {
                    out.push(hydrated)
                }
            }
        }
        return out
    }

    private async catalog(): Promise<Record<string, any>[]> {
        const cacheKey = "ca3d_catalog"
        const cacheTimeKey = "ca3d_catalog_time"
        try {
            const cached = $store.get<Record<string, any>[]>(cacheKey)
            const time = $store.get<number>(cacheTimeKey) || 0
            if (Array.isArray(cached) && cached.length > 0 && Date.now() - time < 10 * 60 * 1000) {
                return cached
            }
        } catch {}

        const nodes = await this.routeData("")
        const list = nodes.find((n) => Array.isArray(n.donghua))?.donghua || []
        if (list.length > 0) {
            try {
                $store.set(cacheKey, list)
                $store.set(cacheTimeKey, Date.now())
            } catch {}
        }
        return list
    }

    private parseServers(raw: string | undefined | null): { label: string; url: string }[] {
        const text = (raw || "").trim()
        if (!text) return []
        if (!text.includes("|")) {
            return text.startsWith("http") ? [{ label: "", url: text }] : []
        }
        const out: { label: string; url: string }[] = []
        for (const line of text.split(/\r?\n/)) {
            if (!line.includes("|")) continue
            const idx = line.indexOf("|")
            const label = line.slice(0, idx).trim()
            let value = line.slice(idx + 1).trim().replace(/\\+$/, "")
            const iframeMatch = value.match(/src=["']([^"']+)["']/i)
            if (iframeMatch) value = iframeMatch[1]
            if (value.startsWith("http") || value.startsWith("//")) {
                out.push({ label, url: value })
            }
        }
        return out
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const all = await this.catalog()
        if (all.length === 0) return []

        const queries = getSearchQueries(opts)
        for (const q of queries) {
            const lower = q.toLowerCase()
            const matched = all.filter((item) => {
                const t = String(item?.title || "").toLowerCase()
                return t.includes(lower)
            })
            if (matched.length > 0) {
                return matched.map((item) => {
                    const id = String(item.id)
                    const url = `${base}/synopsis/${id}`
                    return {
                        id,
                        title: String(item.title),
                        url,
                        subOrDub: "sub",
                    }
                })
            }
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const numericId = id.match(/(\d+)/)?.[1] || id
        const nodes = await this.routeData(`/synopsis/${numericId}`)
        let item = nodes.find((n) => n.item && typeof n.item === "object")?.item
        if (!item) {
            const all = await this.catalog()
            item = all.find((x) => String(x?.id) === numericId)
        }
        if (!item) throw new Error("CA3D item not found")

        const rawEpisodes: any[] = Array.isArray(item.episodes) ? item.episodes : []
        const episodes: EpisodeDetails[] = []

        for (const ep of rawEpisodes) {
            const epKey = ep?.ep != null ? String(ep.ep).trim() : ""
            if (!epKey) continue
            const servers = this.parseServers(ep.url || ep.video)
            if (servers.length === 0) continue
            const previewOnly = servers.every((s) => s.label.toLowerCase() === "review")
            const num = parseInt(epKey.match(/\d+/)?.[0] || "", 10) || 0
            const watchUrl = `${base}/watch/${numericId}/${epKey}`
            episodes.push({
                id: `${numericId}/${epKey}`,
                number: num,
                url: watchUrl,
                title: (ep.title ? String(ep.title) : `Episode ${epKey}`) + (previewOnly ? " (Preview)" : ""),
            })
        }

        return normalizeEpisodes(episodes)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url, base)
        const match = epUrl.match(/\/watch\/(\d+)\/([^/?#]+)/)
        let servers: { label: string; url: string }[] = []

        if (match) {
            try {
                const nodes = await this.routeData(`/watch/${match[1]}/${match[2]}`)
                const epObj = nodes.find((n) => n.episode && typeof n.episode === "object")?.episode
                if (epObj) {
                    servers = this.parseServers(epObj.url || epObj.video)
                }
            } catch {}
        }

        if (servers.length === 0) {
            const res = await cachedFetchText(epUrl, this.headers(base))
            if (res.ok) {
                const $ = LoadDoc(res.text)
                $('select option[value^="http"]').each((_, opt) => {
                    const val = opt.attr("value")
                    if (val) servers.push({ label: opt.text().trim(), url: val })
                })
            }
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
