/// <reference path="../../types/core.d.ts" />
/// <reference path="../../types/online-streaming-provider.d.ts" />

export const BROWSER_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36"

export const MOBILE_UA =
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"

export function getBaseUrl(defaultUrl: string): string {
    try {
        const pref = $getUserPreference("baseUrl")
        if (pref && pref.trim().length > 0) {
            return pref.trim().replace(/\/+$/, "")
        }
    } catch {
        // Ignore if user preference is unavailable
    }
    return defaultUrl.replace(/\/+$/, "")
}

export function fixUrl(url: string | undefined | null, baseUrl: string): string {
    if (!url) return ""
    const u = url.trim()
    if (!u) return ""
    if (u.startsWith("http://") || u.startsWith("https://")) return u
    if (u.startsWith("//")) return "https:" + u
    const base = baseUrl.replace(/\/+$/, "")
    if (u.startsWith("/")) return base + u
    return base + "/" + u
}

export function originOf(url: string): string {
    const m = url.match(/^(https?:\/\/[^/?#]+)/i)
    return m ? m[1] : ""
}

export function hostOf(url: string): string {
    const m = url.match(/^https?:\/\/([^/?#]+)/i)
    return m ? m[1].toLowerCase() : ""
}

export function getHeader(headers: Record<string, string> | undefined, name: string): string | undefined {
    if (!headers) return undefined
    const target = name.toLowerCase()
    for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === target) {
            return headers[k]
        }
    }
    return undefined
}

export function buildCookieHeader(cookies: Record<string, string> | undefined): string {
    if (!cookies) return ""
    const parts: string[] = []
    for (const k of Object.keys(cookies)) {
        if (k && cookies[k] !== undefined) {
            parts.push(`${k}=${cookies[k]}`)
        }
    }
    return parts.join("; ")
}

export function formEncode(params: Record<string, string>): string {
    const parts: string[] = []
    for (const k of Object.keys(params)) {
        parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
    }
    return parts.join("&")
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

export function decodeBase64(input: string): string {
    const clean = input.trim().replace(/[\r\n\s]+/g, "")
    if (!clean) return ""
    try {
        if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
            return Buffer.from(clean, "base64").toString("utf8")
        }
    } catch {
        // Fallback below
    }
    try {
        if (typeof CryptoJS !== "undefined" && CryptoJS.enc?.Base64 && CryptoJS.enc?.Utf8) {
            const parsed = CryptoJS.enc.Base64.parse(clean)
            return CryptoJS.enc.Utf8.stringify(parsed)
        }
    } catch {
        // Fallback below
    }
    // Pure JS fallback
    const bytes: number[] = []
    let buffer = 0
    let bits = 0
    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i]
        if (ch === "=") break
        const idx = B64_CHARS.indexOf(ch)
        if (idx === -1) continue
        buffer = (buffer << 6) | idx
        bits += 6
        if (bits >= 8) {
            bits -= 8
            bytes.push((buffer >> bits) & 0xff)
        }
    }
    let out = ""
    for (let i = 0; i < bytes.length; i++) {
        out += String.fromCharCode(bytes[i])
    }
    try {
        return decodeURIComponent(escape(out))
    } catch {
        return out
    }
}

export function unescapeHtml(str: string): string {
    return str
        .replace(/&quot;/g, '"')
        .replace(/&apos;|&#0?39;|&#x27;/gi, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
}

export function decodeUnicodeEscapes(str: string): string {
    return str
        .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/\\\//g, "/")
}

const BASE62_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

function encodeBase(num: number, radix: number): string {
    if (radix <= 36) return num.toString(radix)
    if (num === 0) return "0"
    let n = num
    let res = ""
    while (n > 0) {
        res = BASE62_ALPHABET[n % radix] + res
        n = Math.floor(n / radix)
    }
    return res
}

export function unpackPacker(html: string): string | null {
    const regex =
        /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)\s*\{[\s\S]*?\}\s*\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])((?:\\.|(?!\5).)*)\5\s*\.split\s*\(\s*['"]\|['"]\s*\)/i
    const m = html.match(regex)
    if (!m) return null

    const quote = m[1]
    const payload = m[2].replace(new RegExp("\\\\" + quote, "g"), quote).replace(/\\\\/g, "\\")
    const radix = parseInt(m[3], 10)
    const count = parseInt(m[4], 10)
    const dict = m[6].split("|")
    if (isNaN(radix) || isNaN(count) || radix < 2 || radix > 62) return null

    const map: Record<string, string> = {}
    for (let i = 0; i < count; i++) {
        const key = encodeBase(i, radix)
        map[key] = dict[i] && dict[i].length > 0 ? dict[i] : key
    }

    return payload.replace(/\b[0-9a-zA-Z]+\b/g, (word) => (word in map ? map[word] : word))
}

export function detectSourceType(url: string): VideoSourceType {
    const lower = url.toLowerCase()
    if (lower.includes(".m3u8") || lower.includes("/hls/") || lower.includes("mpegurl")) return "m3u8"
    if (
        lower.includes(".mp4") ||
        lower.includes(".mkv") ||
        lower.includes(".webm") ||
        lower.includes("videoplayback") ||
        lower.includes("pixeldrain.com/api/file/") ||
        lower.includes("drive.usercontent.google.com") ||
        lower.includes("/public/download/")
    ) {
        return "mp4"
    }
    return "unknown"
}

export function parseQualityLabel(text: string | undefined | null): string {
    if (!text) return "unknown"
    const lower = text.toLowerCase()
    if (lower.includes("2160") || /\b4k\b/.test(lower)) return "2160p"
    if (lower.includes("1440") || lower.includes("quad") || lower.includes("ultra")) return "1440p"
    if (lower.includes("1080") || lower === "full") return "1080p"
    if (lower.includes("720") || lower === "hd") return "720p"
    if (lower.includes("540")) return "540p"
    if (lower.includes("480") || lower === "sd") return "480p"
    if (lower.includes("360") || lower === "low") return "360p"
    if (lower.includes("240") || lower === "lowest" || lower === "mobile") return "240p"
    const m = lower.match(/(\d{3,4})p/)
    if (m) return `${m[1]}p`
    return "unknown"
}

export function qualityRank(quality: string): number {
    const m = quality.match(/(\d{3,4})p/i)
    if (m) return parseInt(m[1], 10)
    if (quality.toLowerCase().includes("auto")) return 9999
    return 0
}

export function getSearchQueries(opts: SearchOptions): string[] {
    const candidates: string[] = []
    const push = (q?: string) => {
        if (!q) return
        const trimmed = q.trim()
        if (trimmed && !candidates.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
            candidates.push(trimmed)
        }
    }

    push(opts.query)
    if (!opts.query) {
        if (opts.media?.romajiTitle) push(opts.media.romajiTitle)
        if (opts.media?.englishTitle) push(opts.media.englishTitle)
    }

    // Add simplified fallback (strip colons/punctuation) only if exact query yields 0 results
    const base = candidates[0]
    if (base) {
        const cleaned = base.replace(/[^a-zA-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim()
        if (cleaned && cleaned.length >= 3) push(cleaned)
    }

    return candidates
}

export async function cachedFetchText(
    url: string,
    headers: Record<string, string>,
    ttlMs = 120000,
    timeout = 12,
): Promise<{ ok: boolean; status: number; text: string; cookies: Record<string, string> }> {
    const cacheKey = `http_cache:${url}`
    try {
        const cached = $store.get<{ ts: number; status: number; text: string; cookies: Record<string, string> }>(
            cacheKey,
        )
        if (cached && Date.now() - cached.ts < ttlMs) {
            return { ok: cached.status >= 200 && cached.status < 300, status: cached.status, text: cached.text, cookies: cached.cookies || {} }
        }
    } catch {}

    const res = await fetch(url, { headers, timeout })
    const text = await res.text()
    const cookies = res.cookies || {}
    if (res.ok) {
        try {
            $store.set(cacheKey, { ts: Date.now(), status: res.status, text, cookies })
        } catch {}
    }
    return { ok: res.ok, status: res.status, text, cookies }
}

export function normalizeEpisodes(raw: EpisodeDetails[]): EpisodeDetails[] {
    const seen = new Set<string>()
    const valid: EpisodeDetails[] = []

    for (const ep of raw) {
        if (!ep.id || !ep.url) continue
        if (seen.has(ep.id)) continue
        seen.add(ep.id)
        const num = Number.isFinite(ep.number) && ep.number > 0 ? Math.floor(ep.number) : 0
        valid.push({ ...ep, number: num })
    }

    valid.sort((a, b) => a.number - b.number)

    // Assign sequential numbers to any unnumbered episodes or fix 0s
    let nextNum = 1
    const usedNums = new Set<number>()
    for (const ep of valid) {
        if (ep.number <= 0 || usedNums.has(ep.number)) {
            while (usedNums.has(nextNum)) nextNum++
            ep.number = nextNum
        }
        usedNums.add(ep.number)
        if (ep.number >= nextNum) nextNum = ep.number + 1
    }

    valid.sort((a, b) => a.number - b.number)
    return valid
}

export function deduplicateVideoSources(sources: VideoSource[]): VideoSource[] {
    const seenUrls = new Set<string>()
    const qualityCounts: Record<string, number> = {}
    const result: VideoSource[] = []

    for (const src of sources) {
        if (!src.url || !src.url.startsWith("http")) continue
        if (seenUrls.has(src.url)) continue
        seenUrls.add(src.url)

        const baseQuality = (src.quality || "auto").trim() || "auto"
        const count = (qualityCounts[baseQuality] || 0) + 1
        qualityCounts[baseQuality] = count
        const uniqueQuality = count === 1 ? baseQuality : `${baseQuality} (${count})`

        result.push({
            url: src.url,
            type: src.type || detectSourceType(src.url),
            quality: uniqueQuality,
            label: src.label,
            subtitles: Array.isArray(src.subtitles) ? src.subtitles : [],
        })
    }

    result.sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality))
    return result
}

export function decodeAstro(v: any): any {
    if (v === null || v === undefined) return null
    if (Array.isArray(v)) {
        if (v.length === 2 && typeof v[0] === "number") {
            const type = v[0]
            const payload = v[1]
            if (type === 0) return decodeAstro(payload)
            if (type === 1 && Array.isArray(payload)) {
                return payload.map((item) => decodeAstro(item))
            }
            return payload
        }
        return v.map((item) => decodeAstro(item))
    }
    if (typeof v === "object") {
        const out: Record<string, any> = {}
        for (const k of Object.keys(v)) {
            out[k] = decodeAstro(v[k])
        }
        return out
    }
    return v
}

export function unflattenDevalue(values: any[]): any {
    const cache: Record<number, any> = {}
    function hydrate(index: number): any {
        if (typeof index !== "number" || index < 0) return null
        if (index in cache) return cache[index]
        const v = values[index]
        if (v === null || v === undefined) {
            cache[index] = null
            return null
        }
        if (Array.isArray(v)) {
            if (typeof v[0] === "string") {
                cache[index] = v[1] ?? null
                return cache[index]
            }
            const arr: any[] = []
            cache[index] = arr
            for (let i = 0; i < v.length; i++) {
                arr.push(hydrate(v[i]))
            }
            return arr
        }
        if (typeof v === "object") {
            const obj: Record<string, any> = {}
            cache[index] = obj
            for (const k of Object.keys(v)) {
                obj[k] = hydrate(v[k])
            }
            return obj
        }
        cache[index] = v
        return v
    }
    return hydrate(0)
}
