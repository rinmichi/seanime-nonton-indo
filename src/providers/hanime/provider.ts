/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    MOBILE_UA,
    deduplicateVideoSources,
    getBaseUrl,
    getSearchQueries,
} from "../../shared/utils"
import { expandM3u8 } from "../../shared/extractors"

const DEFAULT_URL = "https://hanime.tv"
const API_BASE = "https://guest.freeanimehentai.net/api/v11"

export class Provider implements AnimeProvider {
    private baseUrl(): string {
        return getBaseUrl(DEFAULT_URL)
    }

    private headers(base: string): Record<string, string> {
        return {
            "User-Agent": MOBILE_UA,
            Referer: `${base}/`,
            Origin: `${base}/`,
        }
    }

    getSettings(): Settings {
        return {
            episodeServers: ["default"],
            supportsDub: false,
        }
    }

    private async getSearchCatalog(base: string): Promise<Record<string, any>[]> {
        const cacheKey = "hanime_catalog"
        const cacheTimeKey = "hanime_catalog_time"
        try {
            const cached = $store.get<Record<string, any>[]>(cacheKey)
            const time = $store.get<number>(cacheTimeKey) || 0
            if (Array.isArray(cached) && cached.length > 0 && Date.now() - time < 3600000) {
                return cached
            }
        } catch {}

        try {
            const res = await fetch(`${API_BASE}/search_hvs`, {
                headers: this.headers(base),
                timeout: 60,
            })
            if (!res.ok) return []
            const parsed = await res.json()
            const list: Record<string, any>[] = Array.isArray(parsed?.data)
                ? parsed.data
                : Array.isArray(parsed)
                  ? parsed
                  : []
            if (list.length > 0) {
                try {
                    $store.set(cacheKey, list)
                    $store.set(cacheTimeKey, Date.now())
                } catch {}
            }
            return list
        } catch {
            return []
        }
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const catalog = await this.getSearchCatalog(base)
        if (catalog.length === 0) return []

        const queries = getSearchQueries(opts)
        for (const q of queries) {
            const lower = q.toLowerCase()
            const matched: SearchResult[] = []
            for (const item of catalog) {
                const name = String(item?.name || "")
                const slug = String(item?.slug || "")
                const searchTitles = String(item?.search_titles || "")
                if (!name || !slug) continue
                if (
                    name.toLowerCase().includes(lower) ||
                    searchTitles.toLowerCase().includes(lower) ||
                    slug.toLowerCase().includes(lower)
                ) {
                    matched.push({
                        id: slug,
                        title: name,
                        url: `${base}/videos/hentai/${slug}`,
                        subOrDub: "sub",
                    })
                    if (matched.length >= 50) break
                }
            }
            if (matched.length > 0) return matched
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        const slug = id.replace(/\/+$/, "").split("/").pop() || id
        const url = `${base}/videos/hentai/${slug}`

        let title = slug
        try {
            const catalog = await this.getSearchCatalog(base)
            const found = catalog.find((x) => String(x?.slug) === slug)
            if (found?.name) title = String(found.name)
        } catch {}

        return [{ id: slug, number: 1, url, title }]
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const slug = episode.id.replace(/\/+$/, "").split("/").pop() || episode.id
        const pageUrl = `${base}/videos/hentai/${slug}`
        const reqHeaders = this.headers(base)

        // 1. Try guest API video endpoint first (fast path when manifest streams are exposed)
        try {
            const res = await fetch(`${API_BASE}/video?id=${encodeURIComponent(slug)}`, {
                headers: reqHeaders,
            })
            if (res.ok) {
                const data = await res.json()
                const servers: any[] = data?.videos_manifest?.servers || []
                const sources: VideoSource[] = []
                for (const srv of servers) {
                    const streams: any[] = srv?.streams || []
                    for (const st of streams) {
                        const streamUrl = String(st?.url || "").trim()
                        if (!streamUrl.startsWith("http")) continue
                        const height = st?.height ? `${st.height}p` : "auto"
                        sources.push({
                            url: streamUrl,
                            type: "m3u8",
                            quality: height,
                            subtitles: [],
                        })
                    }
                }
                const deduped = deduplicateVideoSources(sources)
                if (deduped.length > 0) {
                    return {
                        server: _server === "default" ? "default" : _server,
                        headers: reqHeaders,
                        videoSources: deduped,
                    }
                }
            }
        } catch {}

        // 2. ChromeDP headless browser interception (mirrors CloudStream's WebViewResolver)
        if (typeof ChromeDP !== "undefined") {
            let browser: ChromeBrowser | null = null
            try {
                browser = await ChromeDP.newBrowser({ timeout: 55, headless: true })
                let streamUrl = ""
                let capturedHeaders: Record<string, string> = {}

                await browser.executeCDP("Network.enable", {})
                browser.listenTarget((ev) => {
                    const req = ev?.params?.request
                    const url: string | undefined = req?.url
                    if (!streamUrl && url && (/\.m3u8(\?|$)/i.test(url) || url.includes("hanime.tv/hls/"))) {
                        streamUrl = url
                        if (req.headers && typeof req.headers === "object") {
                            if (req.headers["User-Agent"]) capturedHeaders["User-Agent"] = req.headers["User-Agent"]
                            if (req.headers["Referer"]) capturedHeaders["Referer"] = req.headers["Referer"]
                            if (req.headers["Origin"]) capturedHeaders["Origin"] = req.headers["Origin"]
                        }
                    }
                })

                await browser.navigate(pageUrl)

                const autoplayJs = `
                    (function () {
                        document.querySelectorAll('astro-island[client="visible"]').forEach(function (el) {
                            if (el.__csStarted || typeof el.start !== 'function') return;
                            el.__csStarted = true;
                            el.setAttribute('client', 'load');
                            try { el.start(); } catch (e) {}
                        });
                        var poster = document.querySelector('[aria-label="Play video"]');
                        if (poster && (window.__csClicks || 0) < 3) {
                            window.__csClicks = (window.__csClicks || 0) + 1;
                            poster.click();
                        }
                        document.querySelectorAll('video').forEach(function (v) {
                            if (v.paused && v.readyState > 0) {
                                v.muted = true;
                                var p = v.play();
                                if (p && p.catch) p.catch(function () {});
                            }
                        });
                    })();
                `

                for (let i = 0; i < 20 && !streamUrl; i++) {
                    try {
                        await browser.evaluate(autoplayJs)
                    } catch {}
                    await browser.sleep(1000)
                }

                if (streamUrl) {
                    const finalHeaders = {
                        Referer: `${base}/`,
                        ...capturedHeaders,
                    }
                    const sources = await expandM3u8(streamUrl, finalHeaders)
                    if (sources.length > 0) {
                        return {
                            server: _server === "default" ? "default" : _server,
                            headers: finalHeaders,
                            videoSources: sources,
                        }
                    }
                }
            } catch {
                // Fall through to error
            } finally {
                if (browser) {
                    try {
                        await browser.close()
                    } catch {}
                }
            }
        }

        throw new Error(
            "Hanime stream manifest requires signed player session (ChromeDP headless Chrome is required in Seanime).",
        )
    }
}
