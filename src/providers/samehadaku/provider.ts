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
            episodeServers: [
                "wibufile",
                "blogger",
                "pixeldrain",
                "filedon",
                "krakenfiles",
                "vidhide",
                "mp4upload",
                "direct",
                "mirror",
            ],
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

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const base = this.baseUrl()
        const queries = getSearchQueries(opts)

        for (const q of queries) {
            try {
                const res = await fetch(`${base}/?s=${encodeURIComponent(q)}`, {
                    headers: this.headers(base),
                    timeout: 15,
                })
                if (!res.ok) continue
                const html = await res.text()
                const $ = LoadDoc(html)

                const results: SearchResult[] = []
                const seen = new Set<string>()

                $("main#main div.animepost, article.animpost, div.animepost").each((_, el) => {
                    const a = el.find("a[href]").first()
                    const href = fixUrl(a.attr("href"), base)
                    if (!href || seen.has(href)) return
                    const title =
                        el.find("div.title h2, div.title, h2.entry-title a, div.lftinfo h2").first().text().trim() ||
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

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const base = this.baseUrl()
        let animeUrl = fixUrl(id, base)

        if (!animeUrl.includes("/anime/")) {
            try {
                const epRes = await fetch(animeUrl, { headers: this.headers(base), timeout: 15 })
                if (epRes.ok) {
                    const $ep = LoadDoc(await epRes.text())
                    const seriesHref = $ep("div.nvs.nvsc a[href]").first().attr("href")
                    if (seriesHref) animeUrl = fixUrl(seriesHref, base)
                }
            } catch {}
        }

        const res = await fetch(animeUrl, { headers: this.headers(base), timeout: 15 })
        if (!res.ok) throw new Error(`Samehadaku failed to load anime page (${res.status})`)
        const html = await res.text()
        const $ = LoadDoc(html)

        const raw: EpisodeDetails[] = []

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
            raw.push({
                id: href,
                number: epNum,
                url: href,
                title: text || `Episode ${epNum}`,
            })
        })

        // Fallback selector in case theme uses .eplister
        if (raw.length === 0) {
            $(".eplister ul li a[href]").each((_, a) => {
                const href = fixUrl(a.attr("href"), base)
                if (!href) return
                const numText = a.find(".epl-num").first().text().trim()
                const epTitle = a.find(".epl-title").first().text().trim() || a.text().trim()
                const epNum =
                    parseInt(numText.match(/\d+/)?.[0] || "", 10) ||
                    parseInt(epTitle.match(/Episode\s?(\d+)/i)?.[1] || "", 10) ||
                    0
                raw.push({ id: href, number: epNum, url: href, title: epTitle || `Episode ${epNum}` })
            })
        }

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
        const $ = LoadDoc(res.text)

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

        // 1. Default iframe already rendered in player container
        $("#player_embed iframe[src], .player-embed iframe[src]").each((_, iframe) => {
            push(iframe.attr("src"), "Player", "")
        })

        // 2. Samehadaku WordPress player_ajax server options
        const ajaxOptions: { post: string; nume: string; type: string; label: string }[] = []
        $("div.east_player_option[data-post], li .east_player_option[data-post]").each((_, el) => {
            const post = (el.attr("data-post") || "").trim()
            const nume = (el.attr("data-nume") || "").trim()
            const type = (el.attr("data-type") || "schtml").trim()
            const label = el.text().trim()
            if (post && nume) {
                ajaxOptions.push({ post, nume, type, label })
            }
        })

        if (ajaxOptions.length > 0) {
            await Promise.all(
                ajaxOptions.map(async (opt) => {
                    try {
                        const r = await fetch(`${base}/wp-admin/admin-ajax.php`, {
                            method: "POST",
                            headers: this.headers(base, {
                                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                                "X-Requested-With": "XMLHttpRequest",
                                Origin: base,
                                Referer: epUrl,
                            }),
                            body: formEncode({
                                action: "player_ajax",
                                post: opt.post,
                                nume: opt.nume,
                                type: opt.type,
                            }),
                            timeout: 10,
                        })
                        if (!r.ok) return
                        const body = await r.text()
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

        // 3. Download links (div#downloadb li / div.download-eps li)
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

        return pickEpisodeServer(groups, _server, "wibufile")
    }
}
