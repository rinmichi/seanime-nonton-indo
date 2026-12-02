/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    deduplicateVideoSources,
    fixUrl,
    getBaseUrl,
    getSearchQueries,
    normalizeEpisodes,
    parseQualityLabel,
} from "../../shared/utils"
import { ExtractedGroup, pickEpisodeServer, resolveEmbedUrl } from "../../shared/extractors"

const DEFAULT_URL = "https://x6.sokuja.uk"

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
            episodeServers: ["mp4", "mirror"],
            supportsDub: false,
        }
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            // 1. JSON search API
            try {
                const res = await fetch(`${base}/api/search?q=${encodeURIComponent(q)}`, {
                    headers: this.headers(base),
                })
                if (res.ok) {
                    const data = await res.json()
                    const items: any[] = Array.isArray(data?.results) ? data.results : []
                    if (items.length > 0) {
                        const out: SearchResult[] = []
                        for (const item of items) {
                            const slug = String(item?.slug || "").trim()
                            const title = String(item?.title || "").trim()
                            if (!slug || !title) continue
                            const url = fixUrl(`/anime/${slug}/`, base)
                            out.push({ id: url, title, url, subOrDub: "sub" })
                        }
                        if (out.length > 0) return out
                    }
                }
            } catch {}

            // 2. HTML search fallback
            try {
                const res = await fetch(`${base}/?s=${encodeURIComponent(q)}`, {
                    headers: this.headers(base),
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)
                const results: SearchResult[] = []
                const seen = new Set<string>()

                $('a.group.block[href*="/anime/"], div.grid a[href*="/anime/"]').each((_, el) => {
                    const href = fixUrl(el.attr("href"), base)
                    if (!href || href.includes("/list-mode/") || seen.has(href)) return
                    const title =
                        el.find("h3, h2").first().text().trim() ||
                        el.find("img").first().attr("alt")?.trim() ||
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

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        let finalUrl = fixUrl(id, base)
        let res = await fetch(finalUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`Sokuja failed to load anime page (${res.status})`)
        let html = await res.text()
        let $ = LoadDoc(html)

        if (!finalUrl.includes("/anime/")) {
            let seriesHref = ""
            $('a[href*="/anime/"]').each((_, a) => {
                if (seriesHref) return
                const h = a.attr("href") || ""
                if (!h.includes("list-mode") && !h.includes("order=")) {
                    seriesHref = h
                }
            })
            if (seriesHref) {
                finalUrl = fixUrl(seriesHref, base)
                res = await fetch(finalUrl, { headers: this.headers(base) })
                if (res.ok) {
                    html = await res.text()
                    $ = LoadDoc(html)
                }
            }
        }

        const raw: EpisodeDetails[] = []
        const epRegex =
            /\\?"id\\?":\s*(\d+),\s*\\?"slug\\?":\s*\\?"([^\\"]+)\\?",\s*\\?"title\\?":\s*\\?"([^\\"]+)\\?",\s*\\?"episodeNumber\\?":\s*(\d+)/g
        const matches: RegExpExecArray[] = []
        let m: RegExpExecArray | null
        while ((m = epRegex.exec(html)) !== null) {
            matches.push(m)
        }

        if (matches.length > 0) {
            for (const match of matches) {
                const epId = match[1]
                const slug = match[2]
                const epTitle = match[3]
                const epNum = parseInt(match[4], 10) || 1
                if (slug.toLowerCase().includes("batch") && matches.length > 1) continue
                const epUrl = fixUrl(`/${slug}/`, base)
                raw.push({
                    id: `${epUrl}::${epId}`,
                    number: epNum,
                    url: epUrl,
                    title: epTitle,
                })
            }
        } else {
            $('div.space-y-1 a, a[href*="-episode-"]').each((_, a) => {
                const href = fixUrl(a.attr("href"), base)
                if (!href) return
                const epText = a.find("span").first().text().trim() || a.text().trim()
                const epNum =
                    parseInt(epText.match(/(?:episode|ep)\s*(\d+)/i)?.[1] || "", 10) ||
                    parseInt(href.match(/-episode-(\d+)-/)?.[1] || "", 10) ||
                    0
                raw.push({ id: href, number: epNum, url: href, title: epText || `Episode ${epNum}` })
            })
        }

        if (raw.length === 0) {
            raw.push({ id: finalUrl, number: 1, url: finalUrl, title: "Full" })
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const parts = episode.id.split("::")
        const pageUrl = fixUrl(parts[0] || episode.url, base)
        let epId = parts[1] || ""

        if (!epId) {
            const res = await fetch(pageUrl, { headers: this.headers(base) })
            if (res.ok) {
                const html = await res.text()
                epId = html.match(/\\?"episodeId\\?":\s*(\d+)/)?.[1] || ""
            }
        }

        if (!epId) {
            throw new Error("Sokuja could not find episodeId")
        }

        const cacheKey = `sokuja_groups:${pageUrl}::${epId}`
        try {
            const cached = $store.get<{ ts: number; groups: ExtractedGroup[] }>(cacheKey)
            if (cached && Date.now() - cached.ts < 120000) {
                return pickEpisodeServer(cached.groups, _server, "mp4")
            }
        } catch {}

        const apiRes = await fetch(`${base}/api/video-mirrors?e=${encodeURIComponent(epId)}`, {
            headers: this.headers(base),
            timeout: 12,
        })
        if (!apiRes.ok) throw new Error(`Sokuja video-mirrors API failed (${apiRes.status})`)
        const data = await apiRes.json()
        const mirrors: any[] = Array.isArray(data?.mirrors) ? data.mirrors : []

        const directMp4s: VideoSource[] = []
        const embedTasks: { url: string; label: string; qualityText: string }[] = []

        for (const mirror of mirrors) {
            const embedUrl = String(mirror?.embedUrl || "").trim()
            if (!embedUrl) continue
            const serverName = String(mirror?.serverName || "SOKUJA").trim()
            const qualityText = String(mirror?.quality || "").trim()
            const embedType = String(mirror?.embedType || "").trim()

            if (embedType === "mp4" || embedUrl.toLowerCase().includes(".mp4")) {
                const q = parseQualityLabel(qualityText)
                directMp4s.push({
                    url: embedUrl,
                    type: "mp4",
                    quality: `${q} - ${serverName}`,
                    subtitles: [],
                })
            } else {
                embedTasks.push({ url: embedUrl, label: serverName, qualityText })
            }
        }

        const groups: ExtractedGroup[] = []
        if (directMp4s.length > 0) {
            groups.push({
                server: "mp4",
                headers: { Referer: `${base}/`, "User-Agent": BROWSER_UA },
                videoSources: deduplicateVideoSources(directMp4s),
            })
        }

        const extractedEmbeds = (
            await Promise.all(
                embedTasks.map((t) =>
                    resolveEmbedUrl(t.url, `${base}/`, { label: t.label, qualityHint: t.qualityText }),
                ),
            )
        ).filter((g): g is ExtractedGroup => g !== null)

        groups.push(...extractedEmbeds)

        if (groups.length > 0) {
            try {
                $store.set(cacheKey, { ts: Date.now(), groups })
            } catch {}
        }

        return pickEpisodeServer(groups, _server, "mp4")
    }
}
