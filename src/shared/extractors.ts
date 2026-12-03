/// <reference path="../../types/core.d.ts" />
/// <reference path="../../types/online-streaming-provider.d.ts" />

import {
    BROWSER_UA,
    decodeUnicodeEscapes,
    deduplicateVideoSources,
    detectSourceType,
    fixUrl,
    formEncode,
    originOf,
    parseQualityLabel,
    unescapeHtml,
    unpackPacker,
} from "./utils"

export interface ExtractedGroup {
    server: string
    headers: Record<string, string>
    videoSources: VideoSource[]
}

function resolveRelativeUrl(url: string, base: string): string {
    if (url.startsWith("http://") || url.startsWith("https://")) return url
    if (url.startsWith("//")) return "https:" + url
    if (url.startsWith("/")) return originOf(base) + url
    const dir = base.replace(/[?#].*$/, "").replace(/[^/]+$/, "")
    return dir + url
}

export async function expandM3u8(
    masterUrl: string,
    headers: Record<string, string>,
    labelPrefix = "",
): Promise<VideoSource[]> {
    const prefix = labelPrefix ? `${labelPrefix} - ` : ""
    const sources: VideoSource[] = []

    try {
        const res = await fetch(masterUrl, { headers })
        if (res.ok) {
            const text = await res.text()
            if (text.includes("#EXT-X-STREAM-INF")) {
                sources.push({
                    url: masterUrl,
                    type: "m3u8",
                    quality: `${prefix}auto`,
                    subtitles: [],
                })
                const lines = text.split(/\r?\n/)
                for (let i = 0; i < lines.length; i++) {
                    const line = lines[i].trim()
                    if (!line.startsWith("#EXT-X-STREAM-INF:")) continue
                    const nextLine = (lines[i + 1] || "").trim()
                    if (!nextLine || nextLine.startsWith("#")) continue
                    const resMatch = line.match(/RESOLUTION=\d+x(\d+)/i)
                    const height = resMatch ? `${resMatch[1]}p` : "auto"
                    const variantUrl = resolveRelativeUrl(nextLine, masterUrl)
                    sources.push({
                        url: variantUrl,
                        type: "m3u8",
                        quality: `${prefix}${height}`,
                        subtitles: [],
                    })
                }
                return deduplicateVideoSources(sources)
            }
        }
    } catch {
        // Fallback to returning master URL directly
    }

    return [
        {
            url: masterUrl,
            type: "m3u8",
            quality: `${prefix}auto`,
            subtitles: [],
        },
    ]
}

export async function extractDailymotion(url: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const m = url.match(/(?:video=|dai\.ly\/|\/video\/)([A-Za-z0-9]+)/)
        if (!m) return null
        const id = m[1]
        const metaRes = await fetch(`https://www.dailymotion.com/player/metadata/video/${id}`, {
            headers: {
                "User-Agent": BROWSER_UA,
                Referer: "https://geo.dailymotion.com/",
            },
        })
        if (!metaRes.ok) return null
        const meta = await metaRes.json()
        if (!meta || meta.error) return null

        const m3u8: string | undefined = meta?.qualities?.auto?.[0]?.url
        if (!m3u8) return null

        const headers = {
            Referer: "https://www.dailymotion.com/",
            "User-Agent": BROWSER_UA,
        }
        const sources = await expandM3u8(m3u8, headers, label)
        if (sources.length === 0) return null

        return {
            server: "dailymotion",
            headers,
            videoSources: sources,
        }
    } catch {
        return null
    }
}

export async function extractOkru(url: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA } })
        if (!res.ok) return null
        const page = await res.text()
        const optMatch = page.match(/data-options=["']([^"']+)["']/)
        if (!optMatch) return null

        const root = JSON.parse(unescapeHtml(optMatch[1]))
        const flashvars = root?.flashvars
        if (!flashvars) return null

        const metadata =
            typeof flashvars.metadata === "string" ? JSON.parse(flashvars.metadata) : flashvars.metadata
        if (!metadata) return null

        const headers = {
            Referer: "https://ok.ru/",
            "User-Agent": BROWSER_UA,
        }
        const prefix = label ? `${label} - ` : ""
        const sources: VideoSource[] = []

        if (metadata.hlsManifestUrl) {
            const hlsSources = await expandM3u8(metadata.hlsManifestUrl, headers, label)
            sources.push(...hlsSources)
        }

        if (Array.isArray(metadata.videos)) {
            for (const v of metadata.videos) {
                const videoUrl = v?.url
                if (typeof videoUrl !== "string" || !videoUrl.startsWith("http")) continue
                const q = parseQualityLabel(v?.name || "sd")
                sources.push({
                    url: videoUrl,
                    type: "mp4",
                    quality: `${prefix}${q}`,
                    subtitles: [],
                })
            }
        }

        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return { server: "okru", headers, videoSources: deduped }
    } catch {
        return null
    }
}

export async function extractVidhide(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, {
            headers: {
                "User-Agent": BROWSER_UA,
                Referer: referer,
            },
        })
        if (!res.ok) return null
        const html = await res.text()
        const unpacked = unpackPacker(html) || html
        const texts = unpacked !== html ? [unpacked, html] : [html]

        let m3u8Url: string | undefined
        for (const text of texts) {
            const m1 = text.match(/['"]?file['"]?\s*:\s*['"]((?:[^'"\\]|\\.)*\.m3u8[^'"]*)['"]/i)
            if (m1) {
                m3u8Url = m1[1].replace(/\\\//g, "/")
                break
            }
            const m2 = text.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i)
            if (m2) {
                m3u8Url = m2[0]
                break
            }
            const m3 = text.match(/['"]file['"]\s*:\s*['"](https?:\/\/[^'"]+)['"]/i)
            if (m3 && !/\.(jpg|jpeg|png|webp|vtt|srt)/i.test(m3[1])) {
                m3u8Url = m3[1]
                break
            }
        }

        if (!m3u8Url) return null
        if (m3u8Url.startsWith("/")) {
            m3u8Url = originOf(url) + m3u8Url
        }
        const origin = originOf(url)
        const headers: Record<string, string> = {
            Referer: url,
            Origin: origin,
            "User-Agent": BROWSER_UA,
        }
        const sources =
            detectSourceType(m3u8Url) === "m3u8"
                ? await expandM3u8(m3u8Url, headers, label)
                : [{ url: m3u8Url, type: "mp4" as VideoSourceType, quality: label ? `${label} - auto` : "auto", subtitles: [] }]

        if (sources.length === 0) return null
        return { server: "vidhide", headers, videoSources: sources }
    } catch {
        return null
    }
}

export async function extractRumble(url: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const m = url.match(/(?:embed\/|v=)([a-zA-Z0-9]+)/)
        if (!m) return null
        const videoId = m[1]
        const res = await fetch(`https://rumble.com/embedJS/u3/?request=video&v=${videoId}`, {
            headers: { "User-Agent": BROWSER_UA },
        })
        if (!res.ok) return null
        const data = await res.json()
        const ua = data?.ua
        if (!ua || typeof ua !== "object") return null

        const prefix = label ? `${label} - ` : ""
        const sources: VideoSource[] = []

        // Rumble can nest formats under ua.mp4 / ua.hls or directly under ua[quality]
        const buckets = ua.mp4 || ua
        for (const key of Object.keys(buckets)) {
            const val = buckets[key]
            let streamUrl: string | undefined
            if (Array.isArray(val) && typeof val[0] === "string") {
                streamUrl = val[0]
            } else if (val && typeof val === "object" && typeof val.url === "string") {
                streamUrl = val.url
            }
            if (!streamUrl || !streamUrl.startsWith("http")) continue
            const q = /^\d+$/.test(key) ? `${key}p` : parseQualityLabel(key)
            sources.push({
                url: streamUrl,
                type: detectSourceType(streamUrl) === "m3u8" ? "m3u8" : "mp4",
                quality: `${prefix}${q}`,
                subtitles: [],
            })
        }

        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return { server: "rumble", headers: { Referer: "https://rumble.com/" }, videoSources: deduped }
    } catch {
        return null
    }
}

export async function extractPlaymogo(url: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const host = originOf(url) || "https://playmogo.com"
        const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA } })
        if (!res.ok) return null
        const doc = await res.text()

        const titleQ = doc.match(/\[(\d+)[Pp]\]/)
        const passMd5 = doc.match(/\/pass_md5\/([^/]+)\/([^/\s"')]+)/)
        if (!passMd5) return null

        const videoBaseRes = await fetch(`${host}${passMd5[0]}`, {
            headers: { Referer: url, "User-Agent": BROWSER_UA },
        })
        if (!videoBaseRes.ok) return null
        const videoBase = (await videoBaseRes.text()).trim()
        if (!videoBase.startsWith("http")) return null

        const token = passMd5[2]
        const expiry = String(Date.now() + 86400000)
        const videoUrl = videoBase.endsWith("~")
            ? `${videoBase}${token}?token=${token}&expiry=${expiry}`
            : `${videoBase}?token=${token}&expiry=${expiry}`

        const q = titleQ ? `${titleQ[1]}p` : parseQualityLabel(videoUrl)
        const quality = label ? `${label} - ${q}` : q

        return {
            server: url.includes("playmogo") ? "playmogo" : "doodstream",
            headers: {
                Referer: host + "/",
                Origin: host,
                "User-Agent": BROWSER_UA,
            },
            videoSources: [
                {
                    url: videoUrl,
                    type: "mp4",
                    quality,
                    subtitles: [],
                },
            ],
        }
    } catch {
        return null
    }
}

export async function extractRubyvid(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, {
            headers: { "User-Agent": BROWSER_UA, Referer: referer },
        })
        if (!res.ok) return null
        const page = await res.text()
        const unpacked = unpackPacker(page) || page
        const m =
            unpacked.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i) ||
            page.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i)
        if (!m) return null

        const origin = originOf(url) || "https://rubyvidhub.com"
        const headers = {
            Referer: `${origin}/`,
            Origin: origin,
            "User-Agent": BROWSER_UA,
        }
        const sources = await expandM3u8(m[1], headers, label)
        if (sources.length === 0) return null
        return { server: "rubyvid", headers, videoSources: sources }
    } catch {
        return null
    }
}

export async function extractGDrive(url: string, label = ""): Promise<ExtractedGroup | null> {
    const id =
        url.match(/\/d\/([\w-]+)/)?.[1] ||
        url.match(/[?&]id=([\w-]+)/)?.[1]
    if (!id) return null
    const direct = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`
    return {
        server: "gdrive",
        headers: { "User-Agent": BROWSER_UA },
        videoSources: [
            {
                url: direct,
                type: "mp4",
                quality: label || "auto",
                subtitles: [],
            },
        ],
    }
}

export async function extractDTube(url: string, label = ""): Promise<ExtractedGroup | null> {
    const id = url.match(/[?&]v=([\w-]+)/)?.[1]
    if (!id) return null
    const masterUrl = `https://nas1.d.tube/videos/${id}/master.m3u8`
    const headers = { Referer: "https://play.d.tube/", "User-Agent": BROWSER_UA }
    const sources = await expandM3u8(masterUrl, headers, label)
    if (sources.length === 0) return null
    return { server: "dtube", headers, videoSources: sources }
}

export async function extractPixeldrain(
    url: string,
    qualityHint = "",
    label = "",
): Promise<ExtractedGroup | null> {
    const id = url.match(/pixeldrain\.com\/(?:u|d|api\/file)\/([A-Za-z0-9]+)/i)?.[1]
    if (!id) return null
    const q = parseQualityLabel(qualityHint)
    const quality = label ? `${label} - ${q}` : q
    return {
        server: "pixeldrain",
        headers: {
            Referer: "https://pixeldrain.com/",
            "User-Agent": BROWSER_UA,
        },
        videoSources: [
            {
                url: `https://pixeldrain.com/api/file/${id}`,
                type: "mp4",
                quality,
                subtitles: [],
            },
        ],
    }
}

export async function extractKrakenfiles(
    url: string,
    qualityHint = "",
    label = "",
): Promise<ExtractedGroup | null> {
    try {
        let pageUrl = url
        if (!url.includes("/view/")) {
            const id = url.match(/\/(?:view|embed-video)\/([\da-zA-Z]+)/)?.[1]
            if (id) pageUrl = `https://krakenfiles.com/embed-video/${id}`
        }
        const res = await fetch(pageUrl, { headers: { "User-Agent": BROWSER_UA } })
        if (!res.ok) return null
        const html = await res.text()
        const $ = LoadDoc(html)

        let videoUrl =
            $('source[src*="krakencloud"]').attr("src") ||
            $('source[type="video/mp4"]').attr("src") ||
            $("video source").attr("src")
        if (!videoUrl) return null
        videoUrl = fixUrl(videoUrl, "https://krakenfiles.com")

        const titleText =
            $("title").text() + " " + $("div.coin-name h1, div.file-name, h1").text() + " " + qualityHint + " " + videoUrl
        const q = parseQualityLabel(titleText)
        const quality = label ? `${label} - ${q}` : q

        return {
            server: "krakenfiles",
            headers: {
                Referer: pageUrl,
                "User-Agent": BROWSER_UA,
            },
            videoSources: [
                {
                    url: videoUrl,
                    type: "mp4",
                    quality,
                    subtitles: [],
                },
            ],
        }
    } catch {
        return null
    }
}

export async function extractFiledon(
    url: string,
    qualityHint = "",
    label = "",
): Promise<ExtractedGroup | null> {
    try {
        const slug =
            url.match(/\/(?:view|embed|d|f)\/([A-Za-z0-9]+)/)?.[1] ||
            url.replace(/\/+$/, "").split("/").pop()
        if (!slug) return null

        const embedUrl = `https://filedon.co/embed/${slug}`
        const res = await fetch(embedUrl, { headers: { "User-Agent": BROWSER_UA } })
        if (!res.ok) return null
        const html = await res.text()
        const $ = LoadDoc(html)
        const raw = $("[data-page]").attr("data-page")
        if (!raw) return null

        const parsed = JSON.parse(unescapeHtml(raw))
        const props = parsed?.props
        if (!props) return null

        const hls = props?.media?.hls_url
        const direct = props?.url
        const streamUrl = hls || direct
        if (!streamUrl || typeof streamUrl !== "string") return null

        const fileName = props?.files?.name || ""
        const q = parseQualityLabel(`${qualityHint} ${fileName} ${streamUrl}`)
        const headers = { Referer: embedUrl, "User-Agent": BROWSER_UA }

        const sources = hls
            ? await expandM3u8(hls, headers, label)
            : [
                  {
                      url: streamUrl,
                      type: "mp4" as VideoSourceType,
                      quality: label ? `${label} - ${q}` : q,
                      subtitles: [],
                  },
              ]
        if (sources.length === 0) return null
        return { server: "filedon", headers, videoSources: sources }
    } catch {
        return null
    }
}

export async function extractBerkasdrive(
    url: string,
    referer: string,
    qualityHint = "",
    label = "",
): Promise<ExtractedGroup | null> {
    try {
        if (url.includes("berkasdrive.com")) {
            const directUrl = url
                .replace("/hal/download/", "/public/download/")
                .replace("/hal/streaming/", "/public/download/")
            const q = parseQualityLabel(qualityHint || url)
            return {
                server: "berkasdrive",
                headers: { Referer: referer, "User-Agent": BROWSER_UA },
                videoSources: [
                    {
                        url: directUrl,
                        type: "mp4",
                        quality: label ? `${label} - ${q}` : q,
                        subtitles: [],
                    },
                ],
            }
        }

        if (url.includes("dlgan.halahgan.com") || url.includes("id=")) {
            const idMatch = url.match(/[?&]id=([^&]+)/)
            if (!idMatch) return null
            const apiUrl = `https://dlgan.halahgan.com/streaming.php?id=${idMatch[1]}&proxy=1`
            const res = await fetch(apiUrl, { headers: { Referer: referer, "User-Agent": BROWSER_UA } })
            if (!res.ok) return null
            const text = await res.text()
            const streamMatch = text.match(/"stream_url"\s*:\s*"([^"]+)"/)
            if (!streamMatch) return null
            const streamUrl = streamMatch[1].replace(/\\\//g, "/")
            const q = parseQualityLabel(qualityHint || url)
            return {
                server: "berkasdrive",
                headers: { Referer: apiUrl, "User-Agent": BROWSER_UA },
                videoSources: [
                    {
                        url: streamUrl,
                        type: "mp4",
                        quality: label ? `${label} - ${q}` : q,
                        subtitles: [],
                    },
                ],
            }
        }
        return null
    } catch {
        return null
    }
}

export async function extractBlogger(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, {
            headers: {
                "User-Agent": BROWSER_UA,
                Referer: referer,
            },
        })
        if (!res.ok) return null
        const page = await res.text()
        const text = decodeUnicodeEscapes(unescapeHtml(page))

        const matches = text.match(/https:\/\/[a-z0-9.-]+\.googlevideo\.com\/videoplayback\?[^"'\s<>\\]+/g) || []
        const seenItags = new Set<string>()
        const prefix = label ? `${label} - ` : ""
        const sources: VideoSource[] = []

        for (const videoUrl of matches) {
            const itag = videoUrl.match(/[?&]itag=(\d+)/)?.[1]
            if (!itag || seenItags.has(itag)) continue
            seenItags.add(itag)
            let q = `itag ${itag}`
            if (itag === "18") q = "360p"
            else if (itag === "59") q = "480p"
            else if (itag === "22") q = "720p"
            else if (itag === "37") q = "1080p"

            sources.push({
                url: videoUrl,
                type: "mp4",
                quality: `${prefix}${q}`,
                subtitles: [],
            })
        }

        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return {
            server: "blogger",
            headers: {
                "User-Agent": BROWSER_UA,
                Referer: "https://www.blogger.com/",
            },
            videoSources: deduped,
        }
    } catch {
        return null
    }
}

export async function extractBtube(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } })
        if (!res.ok) return null
        const html = await res.text()
        const $ = LoadDoc(html)
        const videoSrc = $("source[src]").attr("src") || $("video").attr("src")
        if (!videoSrc) return null

        const itag = videoSrc.match(/[?&]itag=(\d+)/)?.[1]
        let q = "auto"
        if (itag === "18") q = "360p"
        else if (itag === "59") q = "480p"
        else if (itag === "22") q = "720p"
        else if (itag === "37") q = "1080p"

        return {
            server: "btube",
            headers: {
                Referer: "https://www.blogger.com/",
                "User-Agent": BROWSER_UA,
            },
            videoSources: [
                {
                    url: videoSrc,
                    type: detectSourceType(videoSrc) === "m3u8" ? "m3u8" : "mp4",
                    quality: label ? `${label} - ${q}` : q,
                    subtitles: [],
                },
            ],
        }
    } catch {
        return null
    }
}

export async function extractXtwap(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } })
        if (!res.ok) return null
        const html = await res.text()

        const headers = { Referer: url, "User-Agent": BROWSER_UA }
        const sources: VideoSource[] = []

        const fileMatch = html.match(/"file"\s*:\s*"([^"]+)"/)
        if (fileMatch) {
            const masterUrl = fixUrl(fileMatch[1], originOf(url) || "https://xtwap.top")
            if (detectSourceType(masterUrl) === "m3u8") {
                sources.push(...(await expandM3u8(masterUrl, headers, label)))
            } else {
                sources.push({ url: masterUrl, type: "mp4", quality: label || "auto", subtitles: [] })
            }
        }

        if (sources.length === 0) {
            const m3u8 = html.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i)?.[0]
            if (m3u8) {
                sources.push(...(await expandM3u8(m3u8, headers, label)))
            }
        }

        const directSrc = html.match(/<source[^>]+src=["']([^"']+)["']/i)?.[1]
        if (directSrc && directSrc.startsWith("http")) {
            sources.push({
                url: directSrc,
                type: "mp4",
                quality: label ? `${label} - direct` : "direct",
                subtitles: [],
            })
        }

        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return { server: "cepat", headers, videoSources: deduped }
    } catch {
        return null
    }
}

export async function extractUpbolt(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const host = originOf(url)
        if (!host) return null
        const code = url
            .split("?")[0]
            .replace(/\/+$/, "")
            .split("/")
            .pop()
            ?.replace(/\.html$/i, "")
            .split("-")
            .pop()
        if (!code) return null

        const res = await fetch(`${host}/dl`, {
            method: "POST",
            headers: {
                "User-Agent": BROWSER_UA,
                Origin: host,
                Referer: url,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: formEncode({
                op: "embed",
                file_code: code,
                auto: "1",
                referer: referer || "",
            }),
        })
        if (!res.ok) return null
        const page = await res.text()
        const unpacked = unpackPacker(page)
        const texts = unpacked ? [unpacked, page] : [page]

        let stream: string | undefined
        for (const t of texts) {
            const m = t.match(/sources\s*:\s*\[\s*\{\s*["']?file["']?\s*:\s*["']([^"']+)["']/i)
            if (m) {
                stream = m[1].startsWith("//") ? "https:" + m[1] : m[1]
                break
            }
        }
        if (!stream) return null

        const headers = { Referer: `${host}/`, "User-Agent": BROWSER_UA }
        const sources =
            detectSourceType(stream) === "m3u8"
                ? await expandM3u8(stream, headers, label)
                : [{ url: stream, type: "mp4" as VideoSourceType, quality: label || "auto", subtitles: [] }]

        if (sources.length === 0) return null
        return { server: "upbolt", headers, videoSources: sources }
    } catch {
        return null
    }
}

export async function extractVkspeed(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } })
        if (!res.ok) return null
        const html = await res.text()
        const unpacked = unpackPacker(html) || html

        const headers = { Referer: "https://vkspeed.com/", "User-Agent": BROWSER_UA }
        const sources: VideoSource[] = []

        const mp4s = unpacked.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/gi) || []
        for (const mp4 of mp4s) {
            sources.push({
                url: mp4,
                type: "mp4",
                quality: label ? `${label} - ${parseQualityLabel(mp4)}` : parseQualityLabel(mp4),
                subtitles: [],
            })
        }

        const m3u8s = unpacked.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/gi) || []
        for (const m3u8 of m3u8s) {
            sources.push(...(await expandM3u8(m3u8, headers, label)))
        }

        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return { server: "vkspeed", headers, videoSources: deduped }
    } catch {
        return null
    }
}

export async function extractStreampoi(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const targetUrl = url.replace(/\/\/stmpoi\.com\b/i, "//streampoi.com")
        const res = await fetch(targetUrl, { headers: { "User-Agent": BROWSER_UA, Referer: referer } })
        if (!res.ok) return null
        const html = await res.text()
        const unpacked = unpackPacker(html)
        const texts = unpacked ? [unpacked, html] : [html]

        let fileUrl: string | undefined
        for (const t of texts) {
            const m1 = t.match(/sources\s*:\s*\[\s*\{\s*["']?file["']?\s*:\s*["']([^"']+)["']/i)
            if (m1) {
                fileUrl = m1[1]
                break
            }
            const m2 = t.match(/["']?file["']?\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i)
            if (m2) {
                fileUrl = m2[1]
                break
            }
        }
        if (!fileUrl) return null

        const origin = originOf(targetUrl) || "https://streampoi.com"
        const headers = { Referer: targetUrl, Origin: origin, "User-Agent": BROWSER_UA }
        const sources =
            detectSourceType(fileUrl) === "m3u8"
                ? await expandM3u8(fileUrl, headers, label)
                : [{ url: fileUrl, type: "mp4" as VideoSourceType, quality: label || "auto", subtitles: [] }]

        if (sources.length === 0) return null
        return { server: "streampoi", headers, videoSources: sources }
    } catch {
        return null
    }
}

export async function extractMp4Upload(url: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const embedUrl = url.includes("embed-")
            ? url
            : url.replace(/mp4upload\.com\/([a-zA-Z0-9]+)/, "mp4upload.com/embed-$1.html")
        const res = await fetch(embedUrl, {
            headers: { "User-Agent": BROWSER_UA, Referer: "https://www.mp4upload.com/" },
        })
        if (!res.ok) return null
        const html = await res.text()
        const unpacked = unpackPacker(html) || html
        const src =
            unpacked.match(/player\.src\(\s*\{[^}]*src\s*:\s*["']([^"']+)["']/i)?.[1] ||
            unpacked.match(/src\s*:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i)?.[1]
        if (!src) return null

        return {
            server: "mp4upload",
            headers: { Referer: "https://www.mp4upload.com/", "User-Agent": BROWSER_UA },
            videoSources: [
                {
                    url: src,
                    type: "mp4",
                    quality: label || parseQualityLabel(src),
                    subtitles: [],
                },
            ],
        }
    } catch {
        return null
    }
}

export async function extractYourUpload(url: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, {
            headers: { "User-Agent": BROWSER_UA, Referer: "https://www.yourupload.com/" },
        })
        if (!res.ok) return null
        const html = await res.text()
        const file = html.match(/file\s*:\s*['"](https?:\/\/[^'"]+)['"]/i)?.[1]
        if (!file) return null

        return {
            server: "yourupload",
            headers: { Referer: "https://www.yourupload.com/", "User-Agent": BROWSER_UA },
            videoSources: [
                {
                    url: file,
                    type: "mp4",
                    quality: label || "auto",
                    subtitles: [],
                },
            ],
        }
    } catch {
        return null
    }
}

export async function extractGofile(url: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const id = url.match(/gofile\.io\/d\/([A-Za-z0-9]+)/i)?.[1]
        if (!id) return null

        const accRes = await fetch("https://api.gofile.io/accounts", {
            method: "POST",
            headers: { "User-Agent": BROWSER_UA },
        })
        if (!accRes.ok) return null
        const acc = await accRes.json()
        const token = acc?.data?.token
        if (!token) return null

        const contentRes = await fetch(`https://api.gofile.io/contents/${id}?wt=4fd6sg89d7s6`, {
            headers: {
                "User-Agent": BROWSER_UA,
                Authorization: `Bearer ${token}`,
            },
        })
        if (!contentRes.ok) return null
        const content = await contentRes.json()
        const children = content?.data?.children
        if (!children || typeof children !== "object") return null

        const sources: VideoSource[] = []
        for (const k of Object.keys(children)) {
            const item = children[k]
            if (item?.link && typeof item.link === "string") {
                const q = parseQualityLabel(item.name || "")
                sources.push({
                    url: item.link,
                    type: "mp4",
                    quality: label ? `${label} - ${q}` : q,
                    subtitles: [],
                })
            }
        }
        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return {
            server: "gofile",
            headers: {
                Cookie: `accountToken=${token}`,
                Referer: "https://gofile.io/",
                "User-Agent": BROWSER_UA,
            },
            videoSources: deduped,
        }
    } catch {
        return null
    }
}

export async function extractVidara(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    // 1. Try direct HTTP fetch / API first
    try {
        const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } })
        if (res.ok) {
            const html = await res.text()
            const unpacked = unpackPacker(html) || html
            const directM3u8 =
                unpacked.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i)?.[0] ||
                html.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i)?.[0]
            if (directM3u8) {
                const headers = { Referer: "https://vidara.to/", "User-Agent": BROWSER_UA }
                const sources = await expandM3u8(directM3u8, headers, label)
                if (sources.length > 0) return { server: "vidara", headers, videoSources: sources }
            }
        }
    } catch {
        // Fallback to ChromeDP below
    }

    // 2. Fallback: Seanime ChromeDP headless browser interception (mirrors CloudStream WebViewResolver)
    if (typeof ChromeDP !== "undefined") {
        let browser: ChromeBrowser | null = null
        try {
            browser = await ChromeDP.newBrowser({ timeout: 35, headless: true })
            let foundUrl = ""
            await browser.executeCDP("Network.enable", {})
            browser.listenTarget((ev) => {
                const reqUrl: string | undefined = ev?.params?.request?.url
                if (!foundUrl && reqUrl && /\.m3u8(\?|$)/i.test(reqUrl)) {
                    foundUrl = reqUrl
                }
            })
            await browser.navigate(url)
            for (let i = 0; i < 15 && !foundUrl; i++) {
                try {
                    await browser.evaluate(`
                        (function() {
                            try {
                                if (window.jwplayer) {
                                    var p = window.jwplayer();
                                    if (p && p.getState && p.getState() !== 'playing') {
                                        if (p.setMute) p.setMute(true);
                                        if (p.play) p.play();
                                    }
                                }
                            } catch (e) {}
                            var icon = document.querySelector('.jw-display-icon-container, .jw-icon-display');
                            if (icon) icon.click();
                        })()
                    `)
                } catch {}
                await browser.sleep(1000)
            }
            if (foundUrl) {
                const headers = { Referer: "https://vidara.to/", "User-Agent": BROWSER_UA }
                const sources = await expandM3u8(foundUrl, headers, label)
                if (sources.length > 0) return { server: "vidara", headers, videoSources: sources }
            }
        } catch {
            // Ignore ChromeDP failure
        } finally {
            if (browser) {
                try {
                    await browser.close()
                } catch {}
            }
        }
    }

    return null
}

export async function extractWibufile(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const res = await fetch(url, { headers: { Referer: referer, "User-Agent": BROWSER_UA }, timeout: 10 })
        if (!res.ok) return null
        const html = await res.text()

        const headers = { Referer: "https://wibufile.com/", "User-Agent": BROWSER_UA }
        const sources: VideoSource[] = []

        const apiMatch = html.match(/https?:\/\/api\.wibufile\.com\/[^"'\s<>]+/i)
        if (apiMatch) {
            try {
                const apiRes = await fetch(apiMatch[0], { headers, timeout: 10 })
                if (apiRes.ok) {
                    const data = await apiRes.json()
                    const list: any[] = Array.isArray(data?.sources) ? data.sources : []
                    for (const item of list) {
                        const file = String(item?.file || item?.src || "").trim()
                        if (!file.startsWith("http")) continue
                        const q = parseQualityLabel(item?.label || label || file)
                        sources.push({
                            url: file,
                            type: detectSourceType(file) === "m3u8" ? "m3u8" : "mp4",
                            quality: label ? `${label} - ${q}` : q,
                            subtitles: [],
                        })
                    }
                }
            } catch {}
        }

        if (sources.length === 0) {
            const unpacked = unpackPacker(html) || html
            const m3u8 = unpacked.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i)?.[0]
            if (m3u8) {
                sources.push(...(await expandM3u8(m3u8, headers, label)))
            }
            const mp4 = unpacked.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/i)?.[0]
            if (mp4) {
                sources.push({
                    url: mp4,
                    type: "mp4",
                    quality: label ? `${label} - ${parseQualityLabel(mp4)}` : parseQualityLabel(mp4),
                    subtitles: [],
                })
            }
        }

        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return { server: "wibufile", headers, videoSources: deduped }
    } catch {
        return null
    }
}

export async function extractGeneric(url: string, referer: string, label = ""): Promise<ExtractedGroup | null> {
    try {
        const directType = detectSourceType(url)
        if (directType === "m3u8") {
            const headers = { Referer: referer, "User-Agent": BROWSER_UA }
            const sources = await expandM3u8(url, headers, label)
            return { server: "direct", headers, videoSources: sources }
        }
        if (directType === "mp4") {
            return {
                server: "direct",
                headers: { Referer: referer, "User-Agent": BROWSER_UA },
                videoSources: [{ url, type: "mp4", quality: label || parseQualityLabel(url), subtitles: [] }],
            }
        }

        const res = await fetch(url, { headers: { Referer: referer, "User-Agent": BROWSER_UA }, timeout: 8 })
        if (!res.ok) return null
        const html = await res.text()
        const unpacked = unpackPacker(html)
        const texts = unpacked ? [unpacked, html] : [html]

        const origin = originOf(url)
        const headers = { Referer: origin ? `${origin}/` : referer, "User-Agent": BROWSER_UA }
        const sources: VideoSource[] = []

        for (const text of texts) {
            const m3u8Matches = text.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/gi) || []
            for (const m of m3u8Matches) {
                sources.push(...(await expandM3u8(m, headers, label)))
            }
            const mp4Matches = text.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/gi) || []
            for (const mp4 of mp4Matches) {
                if (mp4.includes("preview") || mp4.includes("thumb")) continue
                sources.push({
                    url: mp4,
                    type: "mp4",
                    quality: label ? `${label} - ${parseQualityLabel(mp4)}` : parseQualityLabel(mp4),
                    subtitles: [],
                })
            }
            if (sources.length > 0) break
        }

        const deduped = deduplicateVideoSources(sources)
        if (deduped.length === 0) return null
        return { server: "mirror", headers, videoSources: deduped }
    } catch {
        return null
    }
}

export function classifyEmbedServer(rawUrl: string): string {
    const lower = rawUrl.trim().toLowerCase()
    if (lower.includes("btube3.php")) return "btube"
    if (lower.includes("xtwap.top")) return "cepat"
    if (lower.includes("dailymotion.com") || lower.includes("dai.ly")) return "dailymotion"
    if (lower.includes("ok.ru")) return "okru"
    if (
        lower.includes("vidhide") ||
        lower.includes("morencius.com") ||
        lower.includes("minochinos.com") ||
        lower.includes("bingezove.com") ||
        lower.includes("filelions") ||
        lower.includes("streamwish") ||
        lower.includes("wishfast") ||
        lower.includes("earnvid") ||
        lower.includes("ryderjet") ||
        lower.includes("hglink") ||
        lower.includes("dhcplay") ||
        lower.includes("movearnpre") ||
        lower.includes("smoothpre")
    ) {
        return "vidhide"
    }
    if (lower.includes("rumble.com")) return "rumble"
    if (lower.includes("playmogo.com")) return "playmogo"
    if (lower.includes("dood") || lower.includes("ds2play") || lower.includes("dsvplay")) return "doodstream"
    if (lower.includes("rubyvid") || lower.includes("streamruby")) return "rubyvid"
    if (lower.includes("drive.google.com")) return "gdrive"
    if (lower.includes("d.tube")) return "dtube"
    if (lower.includes("pixeldrain.com")) return "pixeldrain"
    if (lower.includes("krakenfiles.com")) return "krakenfiles"
    if (lower.includes("filedon.co")) return "filedon"
    if (lower.includes("berkasdrive.com") || lower.includes("dlgan.halahgan.com")) return "berkasdrive"
    if (lower.includes("blogger.com")) return "blogger"
    if (lower.includes("upbolt.")) return "upbolt"
    if (lower.includes("vkspeed.com")) return "vkspeed"
    if (lower.includes("streampoi.com") || lower.includes("stmpoi.com")) return "streampoi"
    if (lower.includes("vidara.to")) return "vidara"
    if (lower.includes("mp4upload.com")) return "mp4upload"
    if (lower.includes("yourupload.com")) return "yourupload"
    if (lower.includes("wibufile.com")) return "wibufile"
    if (lower.includes("gofile.io")) return "gofile"
    const directType = detectSourceType(rawUrl)
    if (directType === "mp4" || directType === "m3u8") return "direct"
    return "mirror"
}

export function filterCandidatesForServer<T extends { url: string }>(
    candidates: T[],
    requestedServer: string,
): T[] {
    const target = (requestedServer || "default").toLowerCase()
    if (target === "default") return candidates
    return candidates.filter((c) => {
        const cls = classifyEmbedServer(c.url)
        if (cls === target) return true
        if (target === "doodstream" && cls === "playmogo") return true
        if (target === "playmogo" && cls === "doodstream") return true
        return false
    })
}

export async function resolveEmbedUrl(
    rawUrl: string,
    referer: string,
    options?: { label?: string; qualityHint?: string },
): Promise<ExtractedGroup | null> {
    if (!rawUrl) return null
    const url = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim()
    if (!url.startsWith("http")) return null

    const cls = classifyEmbedServer(url)
    const label = options?.label || ""
    const qualityHint = options?.qualityHint || ""

    switch (cls) {
        case "btube":
            return extractBtube(url, referer, label)
        case "cepat":
            return extractXtwap(url, referer, label)
        case "dailymotion":
            return extractDailymotion(url, label)
        case "okru":
            return extractOkru(url, label)
        case "vidhide":
            return extractVidhide(url, referer, label)
        case "rumble":
            return extractRumble(url, label)
        case "playmogo":
        case "doodstream":
            return extractPlaymogo(url, label)
        case "rubyvid":
            return extractRubyvid(url, referer, label)
        case "gdrive":
            return extractGDrive(url, label)
        case "dtube":
            return extractDTube(url, label)
        case "pixeldrain":
            return extractPixeldrain(url, qualityHint, label)
        case "krakenfiles":
            return extractKrakenfiles(url, qualityHint, label)
        case "filedon":
            return extractFiledon(url, qualityHint, label)
        case "berkasdrive":
            return extractBerkasdrive(url, referer, qualityHint, label)
        case "blogger":
            return extractBlogger(url, referer, label)
        case "upbolt":
            return extractUpbolt(url, referer, label)
        case "vkspeed":
            return extractVkspeed(url, referer, label)
        case "streampoi":
            return extractStreampoi(url, referer, label)
        case "vidara":
            return extractVidara(url, referer, label)
        case "mp4upload":
            return extractMp4Upload(url, label)
        case "yourupload":
            return extractYourUpload(url, label)
        case "wibufile":
            return extractWibufile(url, referer, label)
        case "gofile":
            return extractGofile(url, label)
        default:
            return extractGeneric(url, referer, label)
    }
}

export function pickEpisodeServer(
    groups: ExtractedGroup[],
    requestedServer: string,
    defaultName = "default",
): EpisodeServer {
    const valid = groups.filter((g) => g && g.videoSources.length > 0)
    const target = (requestedServer || "default").toLowerCase()

    // Merge groups that share the same server name
    const mergedByServer: Record<string, ExtractedGroup> = {}
    const order: string[] = []
    for (const g of valid) {
        const key = g.server.toLowerCase()
        if (!mergedByServer[key]) {
            mergedByServer[key] = {
                server: g.server,
                headers: { ...g.headers },
                videoSources: [...g.videoSources],
            }
            order.push(key)
        } else {
            mergedByServer[key].videoSources.push(...g.videoSources)
        }
    }

    if (target !== "default") {
        const chosen =
            mergedByServer[target] ||
            (target === "doodstream" ? mergedByServer["playmogo"] : undefined) ||
            (target === "playmogo" ? mergedByServer["doodstream"] : undefined)
        if (chosen) {
            return {
                server: requestedServer,
                headers: chosen.headers,
                videoSources: deduplicateVideoSources(chosen.videoSources),
            }
        }
        throw new Error(`Server "${requestedServer}" not available for this episode.`)
    }

    if (order.length > 0) {
        const chosen = mergedByServer[order[0]]
        return {
            server: defaultName,
            headers: chosen.headers,
            videoSources: deduplicateVideoSources(chosen.videoSources),
        }
    }

    throw new Error(`No playable video sources found for server "${requestedServer}".`)
}
