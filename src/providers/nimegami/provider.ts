/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    fixUrl,
    getBaseUrl,
    getHeader,
    getSearchQueries,
    normalizeEpisodes,
} from "../../shared/utils"
import { ExtractedGroup, pickEpisodeServer, resolveEmbedUrl } from "../../shared/extractors"

const DEFAULT_URL = "https://nimegami.id"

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
            episodeServers: ["berkasdrive", "krakenfiles", "pixeldrain", "direct"],
            supportsDub: false,
        }
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/anime/?q=${encodeURIComponent(q)}`, {
                    headers: this.headers(base),
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const results: SearchResult[] = []
                const seen = new Set<string>()

                $("article.anime-card, div.anime-grid article").each((_, el) => {
                    const link = el.find("a.poster-link, a.card-title, a[href]").first()
                    const href = fixUrl(link.attr("href"), base)
                    if (!href || seen.has(href)) return
                    const title =
                        el.find("a.card-title, h2, h3").first().text().trim() ||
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
        const pageUrl = fixUrl(id, base)
        const res = await fetch(pageUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`Nimegami failed to load page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const raw: EpisodeDetails[] = []
        $("[id^=download_episode_]").each((_, el) => {
            const attrId = el.attr("id") || ""
            const epId = attrId.replace(/^download_episode_/, "")
            if (!epId) return
            const epNum = parseInt(epId, 10) || 0
            const epName = el.find("h3").first().text().trim() || `Episode ${epId}`
            raw.push({
                id: `${pageUrl}::${epId}`,
                number: epNum,
                url: pageUrl,
                title: epName,
            })
        })

        if (raw.length === 0) {
            raw.push({ id: `${pageUrl}::1`, number: 1, url: pageUrl, title: "Full" })
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const parts = episode.id.split("::")
        const pageUrl = fixUrl(parts[0] || episode.url, base)
        const epId = parts[1] || "1"

        const cacheKey = `nimegami_groups:${pageUrl}::${epId}`
        try {
            const cached = $store.get<{ ts: number; groups: ExtractedGroup[] }>(cacheKey)
            if (cached && Date.now() - cached.ts < 120000) {
                return pickEpisodeServer(cached.groups, _server, "berkasdrive")
            }
        } catch {}

        const res = await fetch(pageUrl, { headers: this.headers(base), timeout: 12 })
        if (!res.ok) throw new Error(`Nimegami failed to load episode page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        let container = $(`#download_episode_${epId}`).first()
        if (container.length() === 0) container = $("#download").first()
        if (container.length() === 0) container = $("body").first()

        const rows = container.find(".download-row")
        const tasks: { href: string; qualityText: string; mirrorName: string }[] = []

        const collectFrom = (scope: DocSelection) => {
            const qualityText = scope.find(".quality-label strong").first().text().trim()
            scope.find('a[href*="/download/"]').each((_, a) => {
                const href = a.attr("href")
                if (!href) return
                tasks.push({
                    href: fixUrl(href, base),
                    qualityText,
                    mirrorName: a.text().trim() || "Download",
                })
            })
        }

        if (rows.length() > 0) {
            rows.each((_, row) => collectFrom(row))
        } else {
            collectFrom(container)
        }

        const groups = (
            await Promise.all(
                tasks.map(async (t): Promise<ExtractedGroup | null> => {
                    try {
                        const r = await fetch(t.href, {
                            headers: this.headers(base),
                            redirect: "manual",
                            timeout: 8,
                        })
                        const location = getHeader(r.headers, "location")
                        if (!location) return null
                        const resolvedUrl = fixUrl(location, base)
                        return resolveEmbedUrl(resolvedUrl, `${base}/`, {
                            qualityHint: t.qualityText,
                            label: t.mirrorName,
                        })
                    } catch {
                        return null
                    }
                }),
            )
        ).filter((g): g is ExtractedGroup => g !== null)

        if (groups.length > 0) {
            try {
                $store.set(cacheKey, { ts: Date.now(), groups })
            } catch {}
        }

        return pickEpisodeServer(groups, _server, "berkasdrive")
    }
}
