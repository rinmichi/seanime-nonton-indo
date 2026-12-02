/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    cachedFetchText,
    decodeBase64,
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

const DEFAULT_URL = "https://donghive.vip"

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
            episodeServers: ["dailymotion", "okru", "vidhide", "rumble", "doodstream"],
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

                $("div.listupd article.bs").each((_, item) => {
                    const a = item.find(".bsx > a").first()
                    const href = fixUrl(a.attr("href"), base)
                    if (!href || seen.has(href)) return

                    const title =
                        item.find(".eggtitle").first().text().trim() ||
                        item.find(".tt h2").first().text().trim() ||
                        item.find(".tt").first().text().trim() ||
                        a.attr("title")?.trim() ||
                        ""
                    if (!title) return

                    seen.add(href)
                    results.push({ id: href, title, url: href, subOrDub: "sub" })
                })

                if (results.length > 0) return results
            } catch {}
        }

        return []
    }

    private async resolveSeriesUrl(url: string, base: string): Promise<string> {
        if (!url.toLowerCase().includes("-episode-")) return url
        try {
            const res = await fetch(url, { headers: this.headers(base) })
            if (res.ok) {
                const html = await res.text()
                const $ = LoadDoc(html)
                const links = $(".ts-breadcrumb a[itemprop=item], .breadcrumb a").map((_, a) => a.attr("href") || "")
                const found = links.find(
                    (l) => l && l.toLowerCase() !== `${base.toLowerCase()}/` && l.toLowerCase() !== url.toLowerCase(),
                )
                if (found) return fixUrl(found, base)
            }
        } catch {}
        const slug = url.replace(/\/+$/, "").split("/").pop() || ""
        const seriesSlug = slug.replace(/-episode-\d+.*$/i, "")
        return seriesSlug && seriesSlug !== slug ? `${base}/${seriesSlug}/` : url
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const fullUrl = fixUrl(id, base)
        const animeUrl = await this.resolveSeriesUrl(fullUrl, base)

        const raw: EpisodeDetails[] = []
        const slug = animeUrl.replace(/\/+$/, "").split("/").pop() || ""

        // 1. WordPress REST API category -> posts (same as CloudStream Donghub)
        try {
            const catRes = await fetch(
                `${base}/wp-json/wp/v2/categories?slug=${encodeURIComponent(slug)}&per_page=1&_fields=id`,
                { headers: this.headers(base) },
            )
            if (catRes.ok) {
                const cats = await catRes.json()
                const catId = Array.isArray(cats) && cats[0]?.id ? String(cats[0].id) : ""
                if (catId) {
                    let apiPage = 1
                    while (apiPage <= 20) {
                        const postRes = await fetch(
                            `${base}/wp-json/wp/v2/posts?categories=${catId}&per_page=100&page=${apiPage}&_fields=id,title,link`,
                            { headers: this.headers(base) },
                        )
                        if (!postRes.ok) break
                        const posts = await postRes.json()
                        if (!Array.isArray(posts) || posts.length === 0) break
                        for (const post of posts) {
                            const epHref = String(post?.link || "")
                            const epTitle = unescapeHtml(String(post?.title?.rendered || "")).trim()
                            if (!epHref || !epTitle) continue
                            const epNum =
                                parseInt(epTitle.match(/(?:Episode|Ep|E)\s*(\d+)/i)?.[1] || "", 10) || 0
                            raw.push({
                                id: epHref,
                                number: epNum,
                                url: epHref,
                                title: epTitle,
                            })
                        }
                        if (posts.length < 100) break
                        apiPage++
                    }
                }
            }
        } catch {}

        // 2. HTML fallback (.eplister)
        if (raw.length === 0) {
            const res = await fetch(animeUrl, { headers: this.headers(base) })
            if (res.ok) {
                const html = await res.text()
                const $ = LoadDoc(html)
                $(".eplister ul li a").each((_, a) => {
                    const epHref = fixUrl(a.attr("href"), base)
                    if (!epHref) return
                    const epTitle = a.find(".epl-title").first().text().trim() || a.text().trim()
                    const epNum =
                        parseInt(a.find(".epl-num").first().text().trim(), 10) ||
                        parseInt(epTitle.match(/(?:Episode|Ep|E)\s*(\d+)/i)?.[1] || "", 10) ||
                        0
                    raw.push({ id: epHref, number: epNum, url: epHref, title: epTitle })
                })
            }
        }

        if (raw.length === 0) {
            raw.push({ id: fullUrl, number: 1, url: fullUrl, title: "Episode 1" })
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`Donghub failed to load episode (${res.status})`)
        const $ = LoadDoc(res.text)

        const candidates: { url: string; label: string }[] = []
        const seen = new Set<string>()
        const addCandidate = (rawUrl: string | undefined, label: string) => {
            if (!rawUrl) return
            const u = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim()
            if (!u.startsWith("http") || seen.has(u)) return
            seen.add(u)
            candidates.push({ url: u, label })
        }

        $("#pembed iframe[src], .player-embed iframe[src]").each((_, iframe) => {
            addCandidate(iframe.attr("src"), "Player")
        })

        $("select.mirror option").each((_, opt) => {
            const encoded = (opt.attr("value") || "").trim()
            const label = opt.text().trim()
            if (encoded.length < 10) return
            if (encoded.startsWith("http://") || encoded.startsWith("https://")) {
                addCandidate(encoded, label)
                return
            }
            const decoded = decodeBase64(encoded)
            const iframeSrc =
                decoded.match(/iframe\s+[^>]*src\s*=\s*['"]([^'"]+)['"]/i)?.[1] ||
                decoded.match(/https?:\/\/[^\s"'<>]+/i)?.[0]
            addCandidate(iframeSrc, label)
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

        return pickEpisodeServer(groups, _server, "dailymotion")
    }
}
