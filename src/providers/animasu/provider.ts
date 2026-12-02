/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import { BROWSER_UA, fixUrl, getBaseUrl, getSearchQueries } from "../../shared/utils"
import { ExtractedGroup, pickEpisodeServer, resolveEmbedUrl } from "../../shared/extractors"

const DEFAULT_URL = "https://animasuid.com"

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
            episodeServers: ["default", "mirror", "direct"],
            supportsDub: false,
        }
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/?s=${encodeURIComponent(q)}`, {
                    headers: this.headers(base),
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const results: SearchResult[] = []
                const seen = new Set<string>()

                $("article, div.item").each((_, el) => {
                    if (el.find("img").length() === 0) return
                    const a = el.find("h2 a, h3 a, a.item-title, a[rel=bookmark]").first()
                    const href = fixUrl(a.attr("href"), base)
                    if (!href || seen.has(href)) return
                    const title =
                        el.find("h2, h3, .title, .entry-title").first().text().trim() ||
                        (a.attr("title") || "").replace(/^Permalink ke:\s*/i, "").trim() ||
                        a.text().trim()
                    if (!title) return
                    seen.add(href)
                    results.push({ id: href, title, url: href, subOrDub: "sub" })
                })

                if (results.length > 0) return results
            } catch {}
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const url = fixUrl(id, base)
        return [{ id: url, number: 1, url, title: "Full Movie" }]
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const res = await fetch(epUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`Animasu failed to load page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const candidates: string[] = []
        const seen = new Set<string>()
        const add = (u: string | undefined) => {
            if (!u) return
            const fixed = u.trim().startsWith("//") ? "https:" + u.trim() : u.trim()
            if (!fixed.startsWith("http") || seen.has(fixed)) return
            seen.add(fixed)
            candidates.push(fixed)
        }

        $("iframe[src]").each((_, iframe) => add(iframe.attr("src")))

        $("script").each((_, script) => {
            const code = script.html() || ""
            const mediaRegex = /(?:file|src|source)['":\s]+["'](https?:\/\/[^"']+\.(?:m3u8|mp4|mkv)[^"']*)["']/gi
            let m: RegExpExecArray | null
            while ((m = mediaRegex.exec(code)) !== null) add(m[1])

            const embedRegex = /["'](https?:\/\/(?:embed\.|player\.|stream\.)[^"']+)["']/gi
            while ((m = embedRegex.exec(code)) !== null) add(m[1])
        })

        const groups = (
            await Promise.all(candidates.map((u) => resolveEmbedUrl(u, epUrl)))
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "default")
    }
}
