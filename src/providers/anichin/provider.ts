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

const DEFAULT_URL = "https://anichin.moe"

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
            episodeServers: ["okru", "vidhide", "rumble", "dailymotion", "doodstream"],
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

                    const ttH2 = item.find(".tt h2").first().text().trim()
                    const ttText = item.find(".tt").first().text().trim()
                    const title = ttH2 || ttText || a.attr("title")?.trim() || ""
                    if (!title) return

                    seen.add(href)
                    results.push({ id: href, title, url: href, subOrDub: "sub" })
                })

                if (results.length > 0) return results
            } catch {
                // Try next query
            }
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const fullUrl = fixUrl(id, base)
        const res = await fetch(fullUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`Anichin failed to load page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const parseEplister = (doc: DocSelectionFunction): EpisodeDetails[] => {
            const list: EpisodeDetails[] = []
            doc(".eplister ul li a").each((_, a) => {
                const epHref = fixUrl(a.attr("href"), base)
                if (!epHref) return
                const epTitle = a.find(".epl-title").first().text().trim()
                const numText = a.find(".epl-num").first().text().trim()
                const epNum = parseInt(numText.match(/\d+/)?.[0] || "", 10) || 0
                list.push({
                    id: epHref,
                    number: epNum,
                    url: epHref,
                    title: epTitle || (epNum ? `Episode ${epNum}` : numText || "Episode"),
                })
            })
            return list
        }

        let raw = parseEplister($)

        if (raw.length === 0) {
            $(".episodelist ul li a").each((_, a) => {
                const epHref = fixUrl(a.attr("href"), base)
                if (!epHref) return
                const epTitle = a.find(".playinfo h3").first().text().trim()
                const epInfo = a.find(".playinfo span").first().text().trim()
                const numMatch =
                    epInfo.match(/(?:Eps?|Episode)\s*(\d+)/i) ||
                    epTitle.match(/(?:Eps?|Episode)\s*(\d+)/i)
                const epNum = parseInt(numMatch?.[1] || "", 10) || 0
                raw.push({
                    id: epHref,
                    number: epNum,
                    url: epHref,
                    title: epTitle || (epNum ? `Episode ${epNum}` : "Episode"),
                })
            })
        }

        if (raw.length === 0) {
            const seriesHref = fixUrl(
                $(".ts-breadcrumb [itemprop=itemListElement]:nth-child(2) a").first().attr("href"),
                base,
            )
            if (seriesHref && seriesHref !== fullUrl) {
                try {
                    const sRes = await fetch(seriesHref, { headers: this.headers(base) })
                    if (sRes.ok) {
                        const sHtml = await sRes.text()
                        raw = parseEplister(LoadDoc(sHtml))
                    }
                } catch {}
            }
        }

        if (raw.length === 0) {
            raw.push({ id: fullUrl, number: 1, url: fullUrl, title: "Full" })
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`Anichin failed to load episode (${res.status})`)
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

        $("#embed_holder iframe[src], .player-embed iframe[src], #pembed iframe[src]").each((_, iframe) => {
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

            const decoded = decodeBase64(encoded).trim()
            if (!decoded) return
            const iframeSrc =
                decoded.match(/<iframe[^>]+src=["']?([^"'>\s]+)/i)?.[1] ||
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

        return pickEpisodeServer(groups, _server, "okru")
    }
}
