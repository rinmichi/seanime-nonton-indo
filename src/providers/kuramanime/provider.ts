/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    buildCookieHeader,
    deduplicateVideoSources,
    fixUrl,
    formEncode,
    getBaseUrl,
    getSearchQueries,
    normalizeEpisodes,
    parseQualityLabel,
} from "../../shared/utils"
import { ExtractedGroup, pickEpisodeServer, resolveEmbedUrl } from "../../shared/extractors"

const DEFAULT_URL = "https://v20.kuramanime.ing"
const AUTH_VALUE = "kJuHHkaqcBFXiGMHQf6bJw8YAyDcwGD8Ur"

export class Provider implements AnimeProvider {
    private baseUrl(): string {
        return getBaseUrl(DEFAULT_URL)
    }

    private headers(base: string, extra?: Record<string, string>): Record<string, string> {
        return {
            "User-Agent": BROWSER_UA,
            Referer: `${base}/`,
            ...(extra || {}),
        }
    }

    getSettings(): Settings {
        return {
            episodeServers: ["kuramadrive", "pixeldrain"],
            supportsDub: false,
        }
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/anime?search=${encodeURIComponent(q)}`, {
                    headers: this.headers(base),
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const results: SearchResult[] = []
                const seen = new Set<string>()

                $("div.product__item").each((_, item) => {
                    const a = item.find('a[href*="/anime/"]').first()
                    const href = fixUrl(a.attr("href"), base).replace(/\/episode\/\d+.*$/, "")
                    if (!href || seen.has(href)) return
                    const title =
                        item.find(".product__item__text h5 a, h5 a, h5").first().text().trim() ||
                        item.find("a").last().text().trim()
                    if (!title) return
                    seen.add(href)
                    results.push({ id: href, title, url: href, subOrDub: "sub" })
                })

                if (results.length === 0) {
                    $('div.anime__text a.anime__list__link, div.anime__text a[href*="/anime/"]').each((_, a) => {
                        const href = fixUrl(a.attr("href"), base).replace(/\/episode\/\d+.*$/, "")
                        const title = a.text().trim()
                        if (!href || !title || seen.has(href)) return
                        seen.add(href)
                        results.push({ id: href, title, url: href, subOrDub: "sub" })
                    })
                }

                if (results.length > 0) return results
            } catch {}
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        let currentUrl = fixUrl(id, base).replace(/\/episode\/.*$/, "")
        const raw: EpisodeDetails[] = []
        const visited = new Set<string>()

        for (let page = 0; page < 30 && currentUrl && !visited.has(currentUrl); page++) {
            visited.add(currentUrl)
            const res = await fetch(currentUrl, { headers: this.headers(base) })
            if (!res.ok) break
            const html = await res.text()
            const $ = LoadDoc(html)

            const epHtml = $("a#episodeLists").first().attr("data-content") || ""
            if (!epHtml) break
            const $ep = LoadDoc(epHtml)

            $ep('a[href*="/episode/"]').each((_, a) => {
                const epHref = a.attr("href")
                const epText = a.text().trim()
                if (!epHref || !epText) return
                if (epText.includes("Terlama") || epText.includes("Terbaru")) return
                const fullHref = fixUrl(epHref, base)
                const epNum = parseInt(fullHref.match(/\/episode\/(\d+)/)?.[1] || "", 10) || 0
                raw.push({
                    id: fullHref,
                    number: epNum,
                    url: fullHref,
                    title: `Episode ${epNum || epText}`,
                })
            })

            const nextPath = $ep("a.page__link__episode:has(i.fa-forward)").first().attr("href")
            currentUrl = nextPath ? fixUrl(nextPath, base) : ""
        }

        return normalizeEpisodes(raw)
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const requested = _server === "default" ? "kuramadrive" : _server
        const cacheKey = `kuramanime_groups:${epUrl}`

        try {
            const cached = $store.get<{ ts: number; groups: ExtractedGroup[] }>(cacheKey)
            if (cached && Date.now() - cached.ts < 120000) {
                return pickEpisodeServer(cached.groups, requested, "kuramadrive")
            }
        } catch {}

        const res = await fetch(epUrl, { headers: this.headers(base) })
        if (!res.ok) throw new Error(`Kuramanime failed to load episode (${res.status})`)

        const cookieHeader = buildCookieHeader(res.cookies)
        const html = await res.text()
        const $ = LoadDoc(html)

        const groups: ExtractedGroup[] = []

        try {
            const csrf = $('meta[name="csrf-token"]').first().attr("content") || ""
            const kk = html.match(/data-kk="([^"]+)"/)?.[1] || ""

            if (csrf && kk) {
                const cfgRes = await fetch(`${base}/assets/js/${kk}.js`, {
                    headers: this.headers(base, cookieHeader ? { Cookie: cookieHeader } : undefined),
                })
                if (cfgRes.ok) {
                    const cfg = await cfgRes.text()
                    const cfgValue = (key: string) =>
                        cfg.match(new RegExp(`${key}:\\s*'([^']+)'`))?.[1] || ""

                    const authParam = cfgValue("MIX_AUTH_ROUTE_PARAM")
                    const pageTokenKey = cfgValue("MIX_PAGE_TOKEN_KEY")
                    const serverKey = cfgValue("MIX_STREAM_SERVER_KEY")
                    const fuckId = `${cfgValue("MIX_AUTH_KEY")}:${cfgValue("MIX_AUTH_TOKEN")}`

                    if (authParam && pageTokenKey && serverKey) {
                        const chars = "abcdefghijklmnopqrstuvwxyz"
                        let reqId = ""
                        for (let i = 0; i < 6; i++) {
                            reqId += chars[Math.floor(Math.random() * chars.length)]
                        }

                        const tokenRes = await fetch(`${base}/assets/${authParam}`, {
                            headers: this.headers(base, {
                                "X-Fuck-ID": fuckId,
                                "X-Request-ID": reqId,
                                "X-Request-Index": "0",
                                ...(cookieHeader ? { Cookie: cookieHeader } : {}),
                            }),
                        })

                        if (tokenRes.ok) {
                            const token = (await tokenRes.text()).trim()
                            if (token) {
                                const postUrl = `${epUrl}?${pageTokenKey}=${encodeURIComponent(token)}&${serverKey}=kuramadrive&page=1`
                                const postRes = await fetch(postUrl, {
                                    method: "POST",
                                    headers: this.headers(base, {
                                        Accept: "text/html, */*; q=0.01",
                                        "Content-Type": "application/x-www-form-urlencoded",
                                        "X-Requested-With": "XMLHttpRequest",
                                        "X-CSRF-TOKEN": csrf,
                                        Origin: base,
                                        Referer: epUrl,
                                        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
                                    }),
                                    body: formEncode({ authorization: AUTH_VALUE }),
                                })

                                if (postRes.ok) {
                                    const postHtml = await postRes.text()
                                    const $post = LoadDoc(postHtml)

                                    const kdSources: VideoSource[] = []
                                    $post("video source[src], source[src]").each((_, source) => {
                                        const src = source.attr("src")
                                        if (!src || !src.startsWith("http")) return
                                        const size = source.attr("size") || ""
                                        const q = size ? `${size}p` : parseQualityLabel(src)
                                        kdSources.push({
                                            url: src,
                                            type: src.includes(".m3u8") ? "m3u8" : "mp4",
                                            quality: q,
                                            subtitles: [],
                                        })
                                    })

                                    if (kdSources.length > 0) {
                                        groups.push({
                                            server: "kuramadrive",
                                            headers: { Referer: `${base}/`, "User-Agent": BROWSER_UA },
                                            videoSources: deduplicateVideoSources(kdSources),
                                        })
                                    }

                                    const pdSources: VideoSource[] = []
                                    let currentQ = "auto"
                                    $post("#animeDownloadLink")
                                        .first()
                                        .children()
                                        .each((_, el) => {
                                            if (el.is("h6")) {
                                                currentQ = parseQualityLabel(el.text())
                                            } else {
                                                el.find("a[href]").each((__, a) => {
                                                    const href = a.attr("href") || ""
                                                    const pdId = href.match(/pixeldrain\.com\/[du]\/(\w+)/i)?.[1]
                                                    if (pdId) {
                                                        pdSources.push({
                                                            url: `https://pixeldrain.com/api/file/${pdId}`,
                                                            type: "mp4",
                                                            quality: currentQ,
                                                            subtitles: [],
                                                        })
                                                    }
                                                })
                                            }
                                        })

                                    if (pdSources.length > 0) {
                                        groups.push({
                                            server: "pixeldrain",
                                            headers: { Referer: "https://pixeldrain.com/", "User-Agent": BROWSER_UA },
                                            videoSources: deduplicateVideoSources(pdSources),
                                        })
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } catch {}

        if (groups.length === 0) {
            const iframes: string[] = []
            $("iframe[src]").each((_, iframe) => {
                const src = iframe.attr("src")
                if (src) iframes.push(fixUrl(src, base))
            })
            const fallbackGroups = (
                await Promise.all(iframes.map((u) => resolveEmbedUrl(u, epUrl)))
            ).filter((g): g is ExtractedGroup => g !== null)
            groups.push(...fallbackGroups)
        }

        if (groups.length > 0) {
            try {
                $store.set(cacheKey, { ts: Date.now(), groups })
            } catch {}
        }

        return pickEpisodeServer(groups, requested, "kuramadrive")
    }
}
