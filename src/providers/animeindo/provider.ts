/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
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

const DEFAULT_URL = "https://anime-indo.lol"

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
            episodeServers: ["cepat", "btube", "blogger", "gdrive"],
            supportsDub: false,
        }
    }

    private episodeToAnimeUrl(url: string, base: string): string {
        const slug = url.replace(/\/+$/, "").split("/").pop() || ""
        const animeSlug = slug.replace(/-episode-\d+.*$/i, "")
        return `${base}/anime/${animeSlug}/`
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/search.php?q=${encodeURIComponent(q)}`, {
                    headers: this.headers(base),
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const results: SearchResult[] = []
                const seen = new Set<string>()

                $("table.otable").each((_, table) => {
                    const descLink = table.find("td.videsc a[href]").first()
                    const thumbLink = table.find("td.vithumb a[href]").first()
                    const href = descLink.attr("href") || thumbLink.attr("href")
                    const title = descLink.text().trim()
                    if (!href || !title) return
                    const fullUrl = fixUrl(href, base)
                    if (seen.has(fullUrl)) return
                    seen.add(fullUrl)
                    results.push({ id: fullUrl, title, url: fullUrl, subOrDub: "sub" })
                })

                if (results.length === 0) {
                    $("div.menu a[href]").each((_, a) => {
                        const inner = a.find("div.list-anime").first()
                        if (inner.length() === 0) return
                        const href = a.attr("href")
                        const title = inner.find("p").first().text().trim()
                        if (!href || !title) return
                        const fullUrl = fixUrl(href, base)
                        if (seen.has(fullUrl)) return
                        seen.add(fullUrl)
                        results.push({ id: fullUrl, title, url: fullUrl, subOrDub: "sub" })
                    })
                }

                if (results.length > 0) return results
            } catch {
                // Try next query
            }
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        let animeUrl = fixUrl(id, base)

        if (!animeUrl.includes("/anime/")) {
            try {
                const epRes = await fetch(animeUrl, { headers: this.headers(base) })
                if (epRes.ok) {
                    const epHtml = await epRes.text()
                    const $ep = LoadDoc(epHtml)
                    const allEpHref = $ep('div.navi a[href*="/anime/"]').first().attr("href")
                    animeUrl = allEpHref ? fixUrl(allEpHref, base) : this.episodeToAnimeUrl(animeUrl, base)
                } else {
                    animeUrl = this.episodeToAnimeUrl(animeUrl, base)
                }
            } catch {
                animeUrl = this.episodeToAnimeUrl(animeUrl, base)
            }
        }

        const res = await fetch(animeUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`AnimeIndo failed to load episodes (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const raw: EpisodeDetails[] = []
        $("div.ep a[href]").each((_, a) => {
            const href = a.attr("href")
            if (!href) return
            const epText = a.text().trim()
            const slug = href.replace(/\/+$/, "").split("/").pop() || ""
            const num =
                parseInt(epText, 10) ||
                parseInt(slug.match(/(\d+)/)?.[1] || "", 10) ||
                0
            const fullUrl = fixUrl(href, base)
            raw.push({
                id: fullUrl,
                number: num,
                url: fullUrl,
                title: epText ? `Episode ${epText}` : `Episode ${num}`,
            })
        })

        // Movie fallback if no episode list exists
        if (raw.length === 0) {
            raw.push({ id: animeUrl, number: 1, url: animeUrl, title: "Full" })
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`AnimeIndo failed to load episode page (${res.status})`)
        const $ = LoadDoc(res.text)

        const candidates: { url: string; label: string }[] = []
        const seen = new Set<string>()
        const addCandidate = (rawUrl: string | undefined, label: string) => {
            if (!rawUrl) return
            const full = fixUrl(rawUrl, base)
            if (!full || seen.has(full)) return
            seen.add(full)
            candidates.push({ url: full, label })
        }

        addCandidate($("iframe#tontonin").first().attr("src"), "Default")
        $("a.server[data-video]").each((_, a) => {
            addCandidate(a.attr("data-video"), a.text().trim() || "Server")
        })
        $("div.navi a[href]").each((_, a) => {
            const href = a.attr("href")
            if (href && href.startsWith("http") && !href.includes(base)) {
                addCandidate(href, a.text().trim() || "Download")
            }
        })

        const filtered = filterCandidatesForServer(candidates, _server)
        if (filtered.length === 0) {
            throw new Error(`Server "${_server}" not available on this episode.`)
        }

        const groups = (
            await Promise.all(
                filtered.map((c) => resolveEmbedUrl(c.url, epUrl, { label: c.label })),
            )
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "cepat")
    }
}
