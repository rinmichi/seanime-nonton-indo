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

function toOrdinal(n: number): string {
    const mod100 = n % 100
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`
    switch (n % 10) {
        case 1:
            return `${n}st`
        case 2:
            return `${n}nd`
        case 3:
            return `${n}rd`
        default:
            return `${n}th`
    }
}

export function getSearchQueries(opts: SearchOptions): string[] {
    const candidates: string[] = []
    const push = (q?: string) => {
        if (!q) return
        const trimmed = q.replace(/\s+/g, " ").trim()
        if (trimmed && !candidates.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
            candidates.push(trimmed)
        }
    }

    push(opts.query)
    if (!opts.query) {
        if (opts.media?.romajiTitle) push(opts.media.romajiTitle)
        if (opts.media?.englishTitle) push(opts.media.englishTitle)
    }

    const base = candidates[0]
    if (base) {
        // Convert "3rd Season" -> "Season 3" (very common on Indonesian anime sites like Otakudesu/Sokuja)
        const ordMatch = base.match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i)
        if (ordMatch) {
            push(base.replace(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i, `Season ${ordMatch[1]}`))
        }
        // Convert "Season 3" -> "3rd Season"
        const seasonMatch = base.match(/\bseason\s+(\d+)\b/i)
        if (seasonMatch) {
            const n = parseInt(seasonMatch[1], 10)
            if (!isNaN(n)) {
                push(base.replace(/\bseason\s+\d+\b/i, `${toOrdinal(n)} Season`))
            }
        }
        // Strip season/part/cour suffix so Seanime's own matcher can pick the right season from site results
        const stripped = base
            .replace(/\b(?:\d+(?:st|nd|rd|th)\s+season|season\s+\d+|part\s+\d+|cour\s+\d+|final\s+season|the\s+final\s+season)\b/gi, "")
            .replace(/\b(?:S\d+|II|III|IV|V)\s*$/i, "")
            .replace(/[:\-–—]+\s*$/, "")
            .replace(/\s+/g, " ")
            .trim()
        if (stripped && stripped.length >= 3) push(stripped)

        // Punctuation-stripped fallback
        const cleaned = base.replace(/[^a-zA-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim()
        if (cleaned && cleaned.length >= 3) push(cleaned)
    }

    return candidates
}

// Pure-JS MD5 (bytes -> 16-byte array) for OpenSSL EVP_BytesToKey key derivation
function md5Bytes(input: number[]): number[] {
    const k = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
        0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
        0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
        0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
        0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
        0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
        0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
    ]
    const s = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
        5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
        4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
        6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ]
    const msg = input.slice()
    const bitLen = msg.length * 8
    msg.push(0x80)
    while (msg.length % 64 !== 56) msg.push(0)
    for (let i = 0; i < 4; i++) msg.push((bitLen >>> (i * 8)) & 0xff)
    for (let i = 0; i < 4; i++) msg.push(Math.floor(bitLen / 0x100000000) >>> (i * 8) & 0xff)

    let a0 = 0x67452301
    let b0 = 0xefcdab89
    let c0 = 0x98badcfe
    let d0 = 0x10325476

    for (let offset = 0; offset < msg.length; offset += 64) {
        const M: number[] = []
        for (let j = 0; j < 16; j++) {
            const p = offset + j * 4
            M[j] = msg[p] | (msg[p + 1] << 8) | (msg[p + 2] << 16) | (msg[p + 3] << 24)
        }
        let A = a0, B = b0, C = c0, D = d0
        for (let i = 0; i < 64; i++) {
            let F: number, g: number
            if (i < 16) {
                F = (B & C) | (~B & D)
                g = i
            } else if (i < 32) {
                F = (D & B) | (~D & C)
                g = (5 * i + 1) % 16
            } else if (i < 48) {
                F = B ^ C ^ D
                g = (3 * i + 5) % 16
            } else {
                F = C ^ (B | ~D)
                g = (7 * i) % 16
            }
            F = (F + A + k[i] + M[g]) | 0
            A = D
            D = C
            C = B
            B = (B + ((F << s[i]) | (F >>> (32 - s[i])))) | 0
        }
        a0 = (a0 + A) | 0
        b0 = (b0 + B) | 0
        c0 = (c0 + C) | 0
        d0 = (d0 + D) | 0
    }

    const out: number[] = []
    for (const word of [a0, b0, c0, d0]) {
        out.push(word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, (word >>> 24) & 0xff)
    }
    return out
}

export function decryptCryptoJsAesJson(ctBase64: string, passphrase: string, ivHex: string, saltHex: string): string {
    const passBytes: number[] = []
    for (let i = 0; i < passphrase.length; i++) passBytes.push(passphrase.charCodeAt(i) & 0xff)
    const saltBytes: number[] = []
    for (let i = 0; i < saltHex.length; i += 2) saltBytes.push(parseInt(saltHex.slice(i, i + 2), 16))

    const d1 = md5Bytes(passBytes.concat(saltBytes))
    const d2 = md5Bytes(d1.concat(passBytes, saltBytes))
    const keyBytes = d1.concat(d2)
    let keyHex = ""
    for (let i = 0; i < keyBytes.length; i++) {
        keyHex += (keyBytes[i] < 16 ? "0" : "") + keyBytes[i].toString(16)
    }

    const key = CryptoJS.enc.Hex.parse(keyHex)
    const iv = CryptoJS.enc.Hex.parse(ivHex)
    return CryptoJS.AES.decrypt(ctBase64, key, { iv }).toString(CryptoJS.enc.Utf8)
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
