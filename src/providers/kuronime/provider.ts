/// <reference path="../../../types/core.d.ts" />
/// <reference path="../../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    cachedFetchText,
    decodeBase64,
    decryptCryptoJsAesJson,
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
const ANIMEKU_API = "https://animeku.org/api/v9/sources"
const MIRROR_PASSPHRASE = "3&!Z0M,VIZ;dZW=="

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
            episodeServers: ["pixeldrain", "vidhide", "mp4upload", "doodstream", "krakenfiles", "gofile"],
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

    private async fetchDecryptedMirrors(
        epUrl: string,
        html: string,
        base: string,
    ): Promise<{ url: string; label: string; qualityHint: string }[]> {
        const cacheKey = `kuronime_mirrors:${epUrl}`
        try {
            const cached = $store.get<{
                ts: number
                items: { url: string; label: string; qualityHint: string }[]
            }>(cacheKey)
            if (cached && Date.now() - cached.ts < 120000) {
                return cached.items
            }
        } catch {}

        const items: { url: string; label: string; qualityHint: string }[] = []
        const seen = new Set<string>()
        const pushItem = (rawUrl: unknown, qualityHint: string, label: string) => {
            if (typeof rawUrl !== "string") return
            const u = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim()
            if (!u.startsWith("http") || seen.has(u)) return
            seen.add(u)
            items.push({ url: u, label, qualityHint })
        }

        const encryptedId = html.match(/_0xa100d42aa\s*=\s*["']([^"']+)["']/)?.[1]
        if (encryptedId) {
            try {
                const apiRes = await fetch(ANIMEKU_API, {
                    method: "POST",
                    headers: {
                        "User-Agent": BROWSER_UA,
                        "Content-Type": "application/json",
                        Referer: `${base}/`,
                        Origin: base,
                    },
                    body: JSON.stringify({ id: encryptedId }),
                    timeout: 12,
                })
                if (apiRes.ok) {
                    const data = await apiRes.json()
                    if (data?.mirror && typeof data.mirror === "string") {
                        const decodedJson = decodeBase64(data.mirror)
                        const payload = JSON.parse(decodedJson)
                        if (payload?.ct && payload?.iv && payload?.s) {
                            const decryptedText = decryptCryptoJsAesJson(
                                payload.ct,
                                MIRROR_PASSPHRASE,
                                payload.iv,
                                payload.s,
                            )
                            const mirrorObj = JSON.parse(decryptedText)
                            for (const kind of ["embed", "download"]) {
                                const groups = mirrorObj?.[kind]
                                if (!groups || typeof groups !== "object") continue
                                for (const resKey of Object.keys(groups)) {
                                    const servers = groups[resKey]
                                    if (!servers || typeof servers !== "object") continue
                                    for (const srvName of Object.keys(servers)) {
                                        pushItem(servers[srvName], resKey, `${srvName} ${resKey}`)
                                    }
                                }
                            }
                        }
                    }
                }
            } catch {}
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
        const res = await cachedFetchText(epUrl, this.headers(base))
        if (!res.ok) throw new Error(`Kuronime failed to load episode (${res.status})`)
        const $ = LoadDoc(res.text)

        const candidates = await this.fetchDecryptedMirrors(epUrl, res.text, base)
        const seen = new Set(candidates.map((c) => c.url))
        const add = (rawUrl: string | undefined, label: string) => {
            if (!rawUrl) return
            const u = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim()
            if (!u.startsWith("http") || seen.has(u)) return
            seen.add(u)
            candidates.push({ url: u, label, qualityHint: "" })
        }

        add($("iframe#iframedc").first().attr("data-src"), "Embed")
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
            await Promise.all(
                filtered.map((c) =>
                    resolveEmbedUrl(c.url, epUrl, { label: c.label, qualityHint: c.qualityHint }),
                ),
            )
        ).filter((g): g is ExtractedGroup => g !== null)

        return pickEpisodeServer(groups, _server, "pixeldrain")
    }
}
