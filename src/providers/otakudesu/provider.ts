/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    MOBILE_UA,
    fixUrl,
    getBaseUrl,
    getHeader,
    getSearchQueries,
    normalizeEpisodes,
} from "../../shared/utils"
import { ExtractedGroup, pickEpisodeServer, resolveEmbedUrl } from "../../shared/extractors"

const DEFAULT_URL = "https://otakudesu.blog"

export class Provider implements AnimeProvider {
    private baseUrl(): string {
        return getBaseUrl(DEFAULT_URL)
    }

    private headers(): Record<string, string> {
        return {
            "User-Agent": MOBILE_UA,
            "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8",
        }
    }

    getSettings(): Settings {
        return {
            episodeServers: ["filedon", "pixeldrain", "krakenfiles", "direct"],
            supportsDub: false,
        }
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/?s=${encodeURIComponent(q)}&post_type=anime`, {
                    headers: this.headers(),
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const results: SearchResult[] = []
                const seen = new Set<string>()

                $("ul.chivsrc > li").each((_, el) => {
                    const a = el.find("h2 > a").first()
                    const href = fixUrl(a.attr("href"), base)
                    const title = a.text().trim()
                    if (!href || !title || seen.has(href)) return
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
        const res = await fetch(pageUrl, { headers: this.headers() })
        if (!res.ok) throw new Error(`Otakudesu failed to load anime page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        // Otakudesu: div.episodelist[1] is the episode list (index 0 is batch)
        const lists = $("div.episodelist")
        const targetList = lists.length() > 1 ? lists.eq(1) : lists.first()

        const raw: EpisodeDetails[] = []
        targetList.find("ul > li").each((_, li) => {
            const a = li.find("a").first()
            const href = fixUrl(a.attr("href"), base)
            const name = a.text().trim()
            if (!href || !name) return
            const lowerName = name.toLowerCase()
            const lowerHref = href.toLowerCase()
            if (
                lowerName.includes("pembatas") ||
                lowerName.includes("dalam proses") ||
                lowerHref.includes("pembatas-episode")
            ) {
                return
            }
            const epNum = parseInt(name.match(/Episode\s?(\d+)/i)?.[1] || "", 10) || 0
            raw.push({
                id: href,
                number: epNum,
                url: href,
                title: name,
            })
        })

        return normalizeEpisodes(raw)
    }

    private async resolveDesuLink(url: string): Promise<string | null> {
        try {
            const r = await fetch(url, { headers: this.headers(), redirect: "manual" })
            const loc = getHeader(r.headers, "location")
            return loc && loc.trim().length > 0 ? loc.trim() : null
        } catch {
            return null
        }
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const cacheKey = `otakudesu_groups:${epUrl}`

        try {
            const cached = $store.get<{ ts: number; groups: ExtractedGroup[] }>(cacheKey)
            if (cached && Date.now() - cached.ts < 120000) {
                return pickEpisodeServer(cached.groups, _server, "filedon")
            }
        } catch {}

        const res = await fetch(epUrl, { headers: this.headers(), timeout: 12 })
        if (!res.ok) throw new Error(`Otakudesu failed to load episode (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const tasks: { href: string; qualityText: string; serverName: string }[] = []

        const SKIP_HOSTS = ["mega.nz", "acefile", "racaty", "mediafire", "zippyshare", "terabox", "1fichier"]
        const SKIP_LABELS = ["mega", "acefile", "odfiles", "racaty", "mediafire", "terabox"]

        $("div.download li").each((_, li) => {
            const qualityText = li.find("strong").first().text().trim()
            li.find("a[href]").each((__, a) => {
                const href = a.attr("href")
                if (!href) return
                const serverName = a.text().trim() || "Download"
                const lowerName = serverName.toLowerCase()
                const lowerHref = href.toLowerCase()
                if (
                    SKIP_LABELS.some((k) => lowerName.includes(k)) ||
                    SKIP_HOSTS.some((h) => lowerHref.includes(h))
                ) {
                    return
                }
                tasks.push({
                    href,
                    qualityText,
                    serverName,
                })
            })
        })

        // Also check embedded player iframe as fallback
        const iframeSrc = $("#embed_holder iframe[src], .responsive-embed-stream iframe[src]").first().attr("src")
        if (iframeSrc) {
            tasks.push({ href: iframeSrc, qualityText: "", serverName: "Embed" })
        }

        const groups = (
            await Promise.all(
                tasks.map(async (t): Promise<ExtractedGroup | null> => {
                    try {
                        let targetUrl = t.href
                        if (targetUrl.includes("link.desustream.com")) {
                            const resolved = await this.resolveDesuLink(targetUrl)
                            if (!resolved) return null
                            targetUrl = resolved
                        }
                        const fixed = fixUrl(targetUrl, base)
                        return resolveEmbedUrl(fixed, epUrl, {
                            qualityHint: t.qualityText,
                            label: t.serverName,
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

        return pickEpisodeServer(groups, _server, "filedon")
    }
}
