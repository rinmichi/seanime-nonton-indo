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

const DEFAULT_URL = "https://kuronime.sbs"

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
            episodeServers: ["krakenfiles", "pixeldrain", "mirror"],
            supportsDub: false,
        }
    }

    private episodeToAnimeUrl(url: string, base: string): string {
        const slug = url.replace(/\/+$/, "").split("/").pop() || ""
        const withoutPrefix = slug.replace(/^nonton-/i, "")
        const animeSlug = withoutPrefix.replace(/-episode-\d+.*$/i, "")
        return `${base}/anime/${animeSlug}/`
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

                $("article.bs, article.bsu").each((_, article) => {
                    const box = article.find("div.bsx, div.bsux").first()
                    const scope = box.length() > 0 ? box : article
                    const a = scope.find("a[href]").first()
                    const href = fixUrl(a.attr("href"), base)
                    if (!href) return

                    const title =
                        (a.attr("title") || "").trim() ||
                        scope.find("div.bsuxtt h2, div.tt h2, h2").first().text().trim()
                    if (!title) return

                    const animeUrl = href.includes("/anime/") ? href : this.episodeToAnimeUrl(href, base)
                    if (seen.has(animeUrl)) return
                    seen.add(animeUrl)
                    results.push({ id: animeUrl, title, url: animeUrl, subOrDub: "sub" })
                })

                if (results.length > 0) return results
            } catch {}
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const animeUrl = id.includes("/anime/") ? fixUrl(id, base) : this.episodeToAnimeUrl(id, base)
        const res = await fetch(animeUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`Kuronime failed to load anime page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const raw: EpisodeDetails[] = []
        $("div.bixbox ul li").each((_, li) => {
            const a = li.find('a[href*="nonton-"]').first()
            const href = fixUrl(a.attr("href"), base)
            const epText = a.text().trim()
            if (!href || !epText) return
            const cleanedText = epText.replace(/Episode\s*/i, "")
            const epNum =
                parseInt(cleanedText.match(/(\d+)/)?.[1] || "", 10) ||
                parseInt(href.match(/episode-(\d+)/i)?.[1] || "", 10) ||
                0
            raw.push({
                id: href,
                number: epNum,
                url: href,
                title: `Episode ${epNum || epText}`,
            })
        })

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`Kuronime failed to load episode (${res.status})`)
        const $ = LoadDoc(res.text)

        const candidates: { url: string; label: string }[] = []
        const seen = new Set<string>()
        const add = (rawUrl: string | undefined, label: string) => {
            if (!rawUrl) return
            const u = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim()
            if (!u.startsWith("http") || seen.has(u)) return
            seen.add(u)
            candidates.push({ url: u, label })
        }

        add($('meta[property="og:video:url"]').first().attr("content"), "Video")
        add($("iframe#iframedc").first().attr("data-src"), "Embed")
        $("iframe[src]").each((_, iframe) => add(iframe.attr("src"), "Player"))

        $("a[href]").each((_, a) => {
            const href = a.attr("href") || ""
            if (href.includes("krakenfiles.com") || href.includes("pixeldrain.com")) {
                add(href, "Download")
            }
        })

        const filtered = filterCandidatesForServer(candidates, _server)
        if (filtered.length === 0) {
            throw new Error(`Server "${_server}" not available on this episode.`)
        }

        const groups = (
            await Promise.all(filtered.map((c) => resolveEmbedUrl(c.url, epUrl, { label: c.label })))
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "krakenfiles")
    }
}
