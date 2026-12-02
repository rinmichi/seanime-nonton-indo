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
} from "../../shared/utils"
import {
    ExtractedGroup,
    filterCandidatesForServer,
    pickEpisodeServer,
    resolveEmbedUrl,
} from "../../shared/extractors"

const DEFAULT_URL = "https://oploverz.ch"
const MAX_EPISODE_PAGES = 60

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
            episodeServers: ["blogger", "upbolt", "vkspeed", "cepat", "gofile"],
            supportsDub: false,
        }
    }

    private episodeUrlToSeriesUrl(epUrl: string, base: string): string {
        const slug = epUrl.replace(/\/+$/, "").split("/").pop() || ""
        const animeSlug = slug.replace(/-episode-\d+.*$/i, "")
        return `${base}/series/${animeSlug}/`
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

                $("div.bsx").each((_, el) => {
                    const a = el.find("a[href]").first()
                    const href = fixUrl(a.attr("href"), base)
                    if (!href || seen.has(href)) return
                    const title =
                        el.find("h2").first().text().trim() ||
                        el.find("div.tt").first().text().trim() ||
                        (a.attr("title") || "").trim()
                    if (!title) return
                    seen.add(href)
                    results.push({ id: href, title, url: href, subOrDub: "sub" })
                })

                if (results.length > 0) return results
            } catch {}
        }

        return []
    }

    private parseEpisodePage($: DocSelectionFunction, base: string): EpisodeDetails[] {
        const list: EpisodeDetails[] = []
        $("div.eplister ul li, ul#episodelist li").each((_, li) => {
            const numEl = li.find("div.epl-num").first()
            if (numEl.length() === 0) return
            const a = li.find("a").first()
            const href = fixUrl(a.attr("href"), base)
            if (!href) return
            const epNum = parseInt(numEl.text().trim(), 10) || 0
            const epTitle = li.find("div.epl-title").first().text().trim() || a.text().trim()
            list.push({ id: href, number: epNum, url: href, title: epTitle || `Episode ${epNum}` })
        })
        return list
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        let finalUrl = fixUrl(id, base)
        let res = await fetch(finalUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`Oploverz failed to load page (${res.status})`)
        let html = await res.text()
        let $ = LoadDoc(html)

        if (!finalUrl.includes("/series/")) {
            const seriesHref =
                $('div.nvs.nvsc a[href], a[aria-label="All Episodes"], a[href*="/series/"]')
                    .first()
                    .attr("href") || this.episodeUrlToSeriesUrl(finalUrl, base)
            if (seriesHref) {
                finalUrl = fixUrl(seriesHref, base)
                res = await fetch(finalUrl, { headers: this.headers(base) })
                if (res.ok) {
                    html = await res.text()
                    $ = LoadDoc(html)
                }
            }
        }

        let lastPage = 1
        $('div.eplister a.page-numbers[href*="ep_page"]').each((_, a) => {
            const href = a.attr("href") || ""
            const p = parseInt(href.match(/ep_page=(\d+)/)?.[1] || "", 10)
            if (!isNaN(p) && p > lastPage) lastPage = p
        })

        const cappedLast = Math.min(lastPage, MAX_EPISODE_PAGES)
        const seriesUrl = finalUrl.split("?")[0]
        const raw: EpisodeDetails[] = [...this.parseEpisodePage($, base)]

        // Fetch remaining episode pages in batches of 6
        const pageNums: number[] = []
        for (let p = 2; p <= cappedLast; p++) pageNums.push(p)

        for (let i = 0; i < pageNums.length; i += 6) {
            const batch = pageNums.slice(i, i + 6)
            const docs = await Promise.all(
                batch.map(async (p) => {
                    try {
                        const r = await fetch(`${seriesUrl}?ep_page=${p}`, { headers: this.headers(base) })
                        if (!r.ok) return []
                        const h = await r.text()
                        return this.parseEpisodePage(LoadDoc(h), base)
                    } catch {
                        return []
                    }
                }),
            )
            for (const list of docs) raw.push(...list)
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`Oploverz failed to load episode (${res.status})`)
        const $ = LoadDoc(res.text)

        const embeds: { url: string }[] = []
        const seen = new Set<string>()
        const addEmbed = (rawUrl: string | undefined | null) => {
            if (!rawUrl) return
            const u = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim()
            if (!u.startsWith("http") || seen.has(u)) return
            seen.add(u)
            embeds.push({ url: u })
        }

        const extractIframeSrc = (decodedHtml: string) =>
            decodedHtml.match(/src\s*=\s*["']([^"']+)["']/i)?.[1]

        $("button.dsu-server").each((_, btn) => {
            addEmbed(btn.attr("data-url"))
            const b64 = (btn.attr("data-embed") || "").trim()
            if (b64) addEmbed(extractIframeSrc(decodeBase64(b64)))
        })

        $("div#pembed iframe, div.player-embed iframe, div.video-content iframe").each((_, iframe) => {
            addEmbed(iframe.attr("src"))
        })

        $("select.mirror option").each((_, opt) => {
            const val = (opt.attr("value") || "").trim()
            if (!val) return
            if (val.startsWith("http")) {
                addEmbed(val)
            } else {
                addEmbed(extractIframeSrc(decodeBase64(val)))
            }
        })

        $('a[href*="gofile.io"], a.dsu-download[href]').each((_, a) => {
            addEmbed(a.attr("href"))
        })

        const filtered = filterCandidatesForServer(embeds, _server)
        if (filtered.length === 0) {
            throw new Error(`Server "${_server}" not available on this episode.`)
        }

        const groups = (
            await Promise.all(filtered.map((c) => resolveEmbedUrl(c.url, epUrl)))
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "blogger")
    }
}
