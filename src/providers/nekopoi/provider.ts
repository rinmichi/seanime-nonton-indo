/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    MOBILE_UA,
    cachedFetchText,
    fixUrl,
    getBaseUrl,
    getSearchQueries,
    normalizeEpisodes,
} from "../../shared/utils"
import {
    ExtractedGroup,
    filterCandidatesForServer,
    pickEpisodeServer,
    resolveEmbedUrl,
} from "../../shared/extractors"

const DEFAULT_URL = "https://nekopoi.care"

export class Provider implements AnimeProvider {
    private baseUrl(): string {
        return getBaseUrl(DEFAULT_URL)
    }

    private headers(): Record<string, string> {
        return {
            "User-Agent": MOBILE_UA,
            "Accept-Language": "id-ID,id;q=0.9",
        }
    }

    getSettings(): Settings {
        return {
            episodeServers: ["playmogo", "streampoi", "vidara", "direct"],
            supportsDub: false,
        }
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/search/${encodeURIComponent(q)}/page/1/`, {
                    headers: this.headers(),
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const results: SearchResult[] = []
                const seen = new Set<string>()

                $("a.nk-search-item").each((_, a) => {
                    const href = fixUrl(a.attr("href"), base)
                    const title = a.find("div.nk-search-info h2").first().text().trim()
                    if (!href || !title || seen.has(href)) return
                    seen.add(href)
                    results.push({ id: href, title, url: href, subOrDub: "sub" })
                })

                if (results.length > 0) return results
            } catch {}
        }

        return []
    }

    private parseEpisodes($: DocSelectionFunction, base: string): EpisodeDetails[] {
        const list: EpisodeDetails[] = []
        $("div.nk-episode-grid ul li a.nk-episode-card").each((_, a) => {
            const epHref = fixUrl(a.attr("href"), base)
            if (!epHref) return
            const epName =
                a.find("div.nk-episode-card-title").first().text().trim() ||
                a.find("span.nk-episode-badge").first().text().trim() ||
                "Episode"
            const lowerName = epName.toLowerCase()
            const lowerHref = epHref.toLowerCase()
            if (lowerName.includes("batch") || lowerHref.includes("/batch-")) return
            const epNum =
                parseInt(epName.match(/(?:episode|ep)\s*(\d+)/i)?.[1] || "", 10) ||
                parseInt(epHref.match(/-episode-(\d+)/i)?.[1] || "", 10) ||
                parseInt(epName.match(/(\d+)/)?.[1] || "", 10) ||
                0
            list.push({ id: epHref, number: epNum, url: epHref, title: epName })
        })
        return list
    }

    private deriveSeriesUrls(epUrl: string, base: string): string[] {
        const slug = epUrl.replace(/\/+$/, "").split("/").pop() || ""
        const m = slug.match(/-episode-\d+.*$/i)
        if (!m || m.index === undefined) return []

        const candidates: string[] = []
        let current = slug.slice(0, m.index)
        candidates.push(current)

        const prefixes = ["uncensored-", "4k-", "hd-", "uncut-", "batch-"]
        while (true) {
            const found = prefixes.find((p) => current.toLowerCase().startsWith(p))
            if (!found) break
            current = current.slice(found.length)
            candidates.push(current)
        }

        return Array.from(new Set(candidates)).map((s) => `${base}/${s}/`)
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const url = fixUrl(id, base)
        const res = await fetch(url, { headers: this.headers() })
        if (!res.ok) throw new Error(`Nekopoi failed to load page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        let raw = this.parseEpisodes($, base)
        if (raw.length === 0) {
            for (const seriesUrl of this.deriveSeriesUrls(url, base)) {
                try {
                    const sRes = await fetch(seriesUrl, { headers: this.headers() })
                    if (!sRes.ok) continue
                    const sHtml = await sRes.text()
                    const found = this.parseEpisodes(LoadDoc(sHtml), base)
                    if (found.length > 0) {
                        raw = found
                        break
                    }
                } catch {}
            }
        }

        if (raw.length === 0) {
            const title =
                $("title").first().text().replace(/\s*-\s*NekoPoi/i, "").trim() ||
                $("h1").first().text().trim() ||
                "Episode 1"
            raw.push({ id: url, number: 1, url, title })
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const res = await cachedFetchText(epUrl, this.headers())
        if (!res.ok) throw new Error(`Nekopoi failed to load episode (${res.status})`)
        const $ = LoadDoc(res.text)

        if (_server === "direct") {
            const directSources: VideoSource[] = []
            $("video source[src]").each((_, source) => {
                const src = (source.attr("src") || "").trim()
                if (src.startsWith("http")) {
                    directSources.push({
                        url: src,
                        type: src.includes(".m3u8") ? "m3u8" : "mp4",
                        quality: "auto",
                        subtitles: [],
                    })
                }
            })
            if (directSources.length === 0) {
                throw new Error('Server "direct" not available on this episode.')
            }
            return {
                server: "direct",
                headers: { Referer: `${base}/`, "User-Agent": MOBILE_UA },
                videoSources: directSources,
            }
        }

        const embeds: { url: string }[] = []
        const seen = new Set<string>()
        $("div.nk-player-frame iframe, div.player-embed iframe, div.tab-content iframe, iframe[src]").each(
            (_, iframe) => {
                const src = (iframe.attr("src") || "").trim()
                if (!src.startsWith("http") || src.includes("discord.com") || seen.has(src)) return
                seen.add(src)
                embeds.push({ url: src })
            },
        )

        const filtered = filterCandidatesForServer(embeds, _server)
        if (filtered.length === 0) {
            throw new Error(`Server "${_server}" not available on this episode.`)
        }

        const groups: ExtractedGroup[] = (
            await Promise.all(filtered.map((c) => resolveEmbedUrl(c.url, epUrl)))
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "playmogo")
    }
}
