/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    cachedFetchText,
    fixUrl,
    formEncode,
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

const DEFAULT_URL = "https://v2.samehadaku.how"

const SKIP_HOSTS = ["mega.nz", "acefile", "racaty", "mediafire", "zippyshare", "terabox", "1fichier"]
const SKIP_LABELS = ["mega", "acefile", "odfiles", "racaty", "mediafire", "terabox", "zippyshare"]

interface CandidateEmbed {
    url: string
    label: string
    qualityHint: string
}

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
            episodeServers: ["filedon", "pixeldrain", "blogger", "gofile", "wibufile", "krakenfiles", "vidhide"],
            supportsDub: false,
        }
    }

    private normalizeQualityHint(raw: string): string {
        const upper = raw.trim().toUpperCase()
        if (upper.includes("4K")) return "2160p"
        if (upper.includes("FULLHD") || upper.includes("1080")) return "1080p"
        if (upper.includes("MP4HD") || upper.includes("720")) return "720p"
        if (upper.includes("480")) return "480p"
        if (upper.includes("360")) return "360p"
        return raw.trim()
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
                const res = await fetch(`${base}/?s=${encodeURIComponent(q)}&post_type=anime`, {
                    headers: this.headers(base),
                    timeout: 15,
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const seriesResults: SearchResult[] = []
                const derivedResults: SearchResult[] = []
                const seen = new Set<string>()

                $("article.animepost, div.animepost, article.animpost").each((_, el) => {
                    const a = el.find("a[href]").first()
                    const rawHref = fixUrl(a.attr("href"), base)
                    if (!rawHref) return
                    const rawTitle =
                        el.find("div.title h2, div.title, h2.entry-title a, h2, div.lftinfo h2").first().text().trim() ||
                        (a.attr("title") || "").trim()
                    if (!rawTitle) return

                    if (rawHref.includes("/anime/")) {
                        if (seen.has(rawHref)) return
                        seen.add(rawHref)
                        seriesResults.push({ id: rawHref, title: rawTitle, url: rawHref, subOrDub: "sub" })
                    } else if (/-episode-\d+/i.test(rawHref)) {
                        const animeUrl = this.episodeToAnimeUrl(rawHref, base)
                        if (seen.has(animeUrl)) return
                        seen.add(animeUrl)
                        const cleanTitle = rawTitle.replace(/\s*Episode\s*\d+.*$/i, "").trim() || rawTitle
                        derivedResults.push({ id: animeUrl, title: cleanTitle, url: animeUrl, subOrDub: "sub" })
                    }
                })

                const combined = [...seriesResults, ...derivedResults]
                if (combined.length > 0) return combined
            } catch {}
        }

        return []
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        let animeUrl = fixUrl(id, base)

        if (!animeUrl.includes("/anime/")) {
            try {
                const epRes = await fetch(animeUrl, { headers: this.headers(base), timeout: 15 })
                if (epRes.ok) {
                    const $ep = LoadDoc(await epRes.text())
                    const seriesHref =
                        $ep('div.nvs a[href*="/anime/"], .naveps a[href*="/anime/"], a[href*="/anime/"]')
                            .first()
                            .attr("href") || this.episodeToAnimeUrl(animeUrl, base)
                    if (seriesHref) animeUrl = fixUrl(seriesHref, base)
                }
            } catch {
                animeUrl = this.episodeToAnimeUrl(animeUrl, base)
            }
        }

        const res = await fetch(animeUrl, { headers: this.headers(base), timeout: 15 })
        if (!res.ok) throw new Error(`Samehadaku failed to load anime page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const byUrl: Record<string, EpisodeDetails> = {}

        // 1. Classic Samehadaku theme (.lstepsiode)
        $("div.lstepsiode ul li").each((_, li) => {
            const a = li.find("span.lchx > a, a[href]").first()
            const href = fixUrl(a.attr("href"), base)
            if (!href) return
            const text = a.text().trim()
            const epsBadge = li.find(".epsright .eps a, .eps a").first().text().trim()
            const epNum =
                parseInt(text.match(/Episode\s?(\d+)/i)?.[1] || "", 10) ||
                parseInt(epsBadge.match(/(\d+)/)?.[1] || "", 10) ||
                parseInt(href.match(/episode-(\d+)/i)?.[1] || "", 10) ||
                0
            byUrl[href] = { id: href, number: epNum, url: href, title: text || `Episode ${epNum}` }
        })

        // 2. v2 Tailwind theme (main a[href*="-episode-"])
        if (Object.keys(byUrl).length === 0) {
            const animeSlug = animeUrl.replace(/\/+$/, "").split("/").pop()?.toLowerCase() || ""
            const scope = $("main, #main").length() > 0 ? $("main, #main") : $("body")
            scope.find('a[href*="-episode-"]').each((_, a) => {
                const href = fixUrl(a.attr("href"), base)
                if (!href || href.includes("/batch")) return
                const lowerHref = href.toLowerCase()
                // Ignore unrelated sidebar/recommendation links when we know the series slug
                if (animeSlug && !lowerHref.includes(animeSlug)) return
                const text = a.text().trim()
                const epNum =
                    parseInt(href.match(/-episode-(\d+)/i)?.[1] || "", 10) ||
                    parseInt(text.match(/Episode\s?(\d+)/i)?.[1] || "", 10) ||
                    parseInt(text.match(/^(\d+)$/)?.[1] || "", 10) ||
                    0
                const existing = byUrl[href]
                const betterTitle =
                    text.length > 3 && !/^\d+$/.test(text)
                        ? text
                        : existing?.title || (epNum ? `Episode ${epNum}` : "Episode")
                byUrl[href] = {
                    id: href,
                    number: epNum || existing?.number || 0,
                    url: href,
                    title: betterTitle,
                }
            })
        }

        // 3. Generic .eplister fallback
        if (Object.keys(byUrl).length === 0) {
            $(".eplister ul li a[href]").each((_, a) => {
                const href = fixUrl(a.attr("href"), base)
                if (!href) return
                const numText = a.find(".epl-num").first().text().trim()
                const epTitle = a.find(".epl-title").first().text().trim() || a.text().trim()
                const epNum =
                    parseInt(numText.match(/\d+/)?.[0] || "", 10) ||
                    parseInt(epTitle.match(/Episode\s?(\d+)/i)?.[1] || "", 10) ||
                    0
                byUrl[href] = { id: href, number: epNum, url: href, title: epTitle || `Episode ${epNum}` }
            })
        }

        const raw = Object.values(byUrl)
        if (raw.length === 0) {
            raw.push({ id: animeUrl, number: 1, url: animeUrl, title: "Full" })
        }

        return normalizeEpisodes(raw)
    }

    private async collectEpisodeCandidates(epUrl: string, base: string): Promise<CandidateEmbed[]> {
        const cacheKey = `samehadaku_candidates:${epUrl}`
        try {
            const cached = $store.get<{ ts: number; items: CandidateEmbed[] }>(cacheKey)
            if (cached && Date.now() - cached.ts < 120000) {
                return cached.items
            }
        } catch {}

        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`Samehadaku failed to load episode (${res.status})`)
        const html = res.text
        const $ = LoadDoc(html)

        const items: CandidateEmbed[] = []
        const seen = new Set<string>()
        const push = (rawUrl: string | undefined, label: string, qualityHint: string) => {
            if (!rawUrl) return
            const u = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim()
            if (!u.startsWith("http") || seen.has(u)) return
            const lower = u.toLowerCase()
            if (SKIP_HOSTS.some((h) => lower.includes(h))) return
            seen.add(u)
            items.push({ url: u, label, qualityHint: this.normalizeQualityHint(qualityHint) })
        }

        // 1. Default iframe rendered directly on the page (usually Blogger / Filedon)
        $("iframe[src]").each((_, iframe) => {
            const src = iframe.attr("src") || ""
            if (src.includes("blogger.com") || src.includes("filedon") || src.includes("wibufile") || src.includes("vidhide")) {
                push(src, "Player", "")
            }
        })

        // 2. Download links (div#downloadb li / div.download-eps li) — 360p/480p/720p/1080p Filedon, PixelDrain, Gofile
        $("div#downloadb li, div.download-eps li").each((_, li) => {
            const qualityText = li.find("strong").first().text().trim()
            li.find("a[href]").each((__, a) => {
                const href = a.attr("href")
                if (!href) return
                const label = a.text().trim() || "Download"
                if (SKIP_LABELS.some((k) => label.toLowerCase().includes(k))) return
                push(fixUrl(href, base), label, qualityText)
            })
        })

        // 3. WordPress player_ajax options (including v2 nonce!)
        const nonce = html.match(/"nonce"\s*:\s*"([^"]+)"/)?.[1] || ""
        const ajaxOptions: { post: string; nume: string; type: string; label: string }[] = []
        $(".east_player_option[data-post]").each((_, el) => {
            const post = (el.attr("data-post") || "").trim()
            const nume = (el.attr("data-nume") || "").trim()
            const type = (el.attr("data-type") || "schtml").trim()
            const label = el.text().trim()
            if (!post || !nume) return
            if (SKIP_LABELS.some((k) => label.toLowerCase().includes(k))) return
            ajaxOptions.push({ post, nume, type, label })
        })

        if (ajaxOptions.length > 0) {
            await Promise.all(
                ajaxOptions.map(async (opt) => {
                    try {
                        const params: Record<string, string> = {
                            action: "player_ajax",
                            post: opt.post,
                            nume: opt.nume,
                            type: opt.type,
                        }
                        if (nonce) params.nonce = nonce
                        const r = await fetch(`${base}/wp-admin/admin-ajax.php`, {
                            method: "POST",
                            headers: this.headers(base, {
                                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                                "X-Requested-With": "XMLHttpRequest",
                                Origin: base,
                                Referer: epUrl,
                            }),
                            body: formEncode(params),
                            timeout: 10,
                        })
                        if (!r.ok) return
                        const body = await r.text()
                        if (!body || body.trim() === "-1" || body.trim() === "0") return
                        const $frag = LoadDoc(body)
                        const iframeSrc =
                            $frag("iframe[src]").first().attr("src") ||
                            body.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1]
                        if (iframeSrc) {
                            push(iframeSrc, opt.label, opt.label)
                        }
                    } catch {}
                }),
            )
        }

        if (items.length > 0) {
            try {
                $store.set(cacheKey, { ts: Date.now(), items })
            } catch {}
        }
        return items
    }

    async findEpisodeServer(episode: EpisodeDetails, _server: string): Promise<EpisodeServer> {
        const base = this.baseUrl()
        const epUrl = fixUrl(episode.url || episode.id, base)
        const candidates = await this.collectEpisodeCandidates(epUrl, base)

        const filtered = filterCandidatesForServer(candidates, _server)
        if (filtered.length === 0) {
            throw new Error(`Server "${_server}" not available on this episode.`)
        }

        const groups = (
            await Promise.all(
                filtered.map((c) =>
                    resolveEmbedUrl(c.url, epUrl, { label: c.label, qualityHint: c.qualityHint }),
                ),
            )
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "filedon")
    }
}
