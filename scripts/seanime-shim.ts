import * as cheerio from "cheerio"
import CryptoJS from "crypto-js"
import type { AnyNode } from "domhandler"

export interface SeanimeShimOptions {
    userPrefs?: Record<string, string>
}

class ShimDocSelection {
    private $: cheerio.CheerioAPI
    private sel: cheerio.Cheerio<AnyNode>
    private prevSel?: ShimDocSelection

    constructor($: cheerio.CheerioAPI, sel: cheerio.Cheerio<AnyNode>, prevSel?: ShimDocSelection) {
        this.$ = $
        this.sel = sel
        this.prevSel = prevSel
    }

    attr(name: string): string | undefined {
        return this.sel.first().attr(name)
    }

    attrs(): Record<string, string> {
        const el = this.sel.first().get(0) as any
        return el?.attribs ? { ...el.attribs } : {}
    }

    children(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.children(selector) : this.sel.children(), this)
    }

    closest(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.closest(selector) : this.sel.parent(), this)
    }

    contents(): ShimDocSelection {
        return new ShimDocSelection(this.$, this.sel.contents(), this)
    }

    contentsFiltered(selector: string): ShimDocSelection {
        return new ShimDocSelection(this.$, this.sel.contents().filter(selector), this)
    }

    data(name?: string): any {
        const attrs = this.attrs()
        if (typeof name === "string") {
            return attrs[`data-${name}`]
        }
        const out: Record<string, string> = {}
        for (const [k, v] of Object.entries(attrs)) {
            if (k.startsWith("data-")) {
                out[k.slice(5)] = v
            }
        }
        return out
    }

    each(callback: (index: number, element: ShimDocSelection) => void): ShimDocSelection {
        this.sel.each((idx, el) => {
            callback(idx, new ShimDocSelection(this.$, this.$(el), this))
        })
        return this
    }

    end(): ShimDocSelection {
        return this.prevSel ?? this
    }

    eq(index: number): ShimDocSelection {
        return new ShimDocSelection(this.$, this.sel.eq(index), this)
    }

    filter(selector: string | ((index: number, element: ShimDocSelection) => boolean)): ShimDocSelection {
        if (typeof selector === "string") {
            return new ShimDocSelection(this.$, this.sel.filter(selector), this)
        }
        return new ShimDocSelection(
            this.$,
            this.sel.filter((idx, el) => selector(idx, new ShimDocSelection(this.$, this.$(el), this))),
            this,
        )
    }

    find(selector: string): ShimDocSelection {
        return new ShimDocSelection(this.$, this.sel.find(selector), this)
    }

    first(): ShimDocSelection {
        return new ShimDocSelection(this.$, this.sel.first(), this)
    }

    has(selector: string): ShimDocSelection {
        return new ShimDocSelection(this.$, this.sel.has(selector), this)
    }

    text(): string {
        return this.sel.text()
    }

    html(): string | null {
        return this.sel.first().html()
    }

    is(selector: string | ((index: number, element: ShimDocSelection) => boolean)): boolean {
        if (typeof selector === "string") {
            return this.sel.is(selector)
        }
        let matched = false
        this.sel.each((idx, el) => {
            if (!matched && selector(idx, new ShimDocSelection(this.$, this.$(el), this))) {
                matched = true
            }
        })
        return matched
    }

    last(): ShimDocSelection {
        return new ShimDocSelection(this.$, this.sel.last(), this)
    }

    length(): number {
        return this.sel.length
    }

    map<T>(callback: (index: number, element: ShimDocSelection) => T): T[] {
        const out: T[] = []
        this.sel.each((idx, el) => {
            out.push(callback(idx, new ShimDocSelection(this.$, this.$(el), this)))
        })
        return out
    }

    next(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.next(selector) : this.sel.next(), this)
    }

    nextAll(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.nextAll(selector) : this.sel.nextAll(), this)
    }

    nextUntil(selector: string, until?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, until ? this.sel.nextUntil(selector, until) : this.sel.nextUntil(selector), this)
    }

    not(selector: string | ((index: number, element: ShimDocSelection) => boolean)): ShimDocSelection {
        if (typeof selector === "string") {
            return new ShimDocSelection(this.$, this.sel.not(selector), this)
        }
        return new ShimDocSelection(
            this.$,
            this.sel.not((idx, el) => selector(idx, new ShimDocSelection(this.$, this.$(el), this))),
            this,
        )
    }

    parent(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.parent(selector) : this.sel.parent(), this)
    }

    parents(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.parents(selector) : this.sel.parents(), this)
    }

    parentsUntil(selector: string, until?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, until ? this.sel.parentsUntil(selector, until) : this.sel.parentsUntil(selector), this)
    }

    prev(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.prev(selector) : this.sel.prev(), this)
    }

    prevAll(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.prevAll(selector) : this.sel.prevAll(), this)
    }

    prevUntil(selector: string, until?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, until ? this.sel.prevUntil(selector, until) : this.sel.prevUntil(selector), this)
    }

    siblings(selector?: string): ShimDocSelection {
        return new ShimDocSelection(this.$, selector ? this.sel.siblings(selector) : this.sel.siblings(), this)
    }
}

export function createSeanimeGlobals(options: SeanimeShimOptions = {}) {
    const storeMap = new Map<string, any>()
    const userPrefs = options.userPrefs ?? {}

    function LoadDoc(html: string) {
        const $ = cheerio.load(html || "")
        return (selector: string) => new ShimDocSelection($, $(selector))
    }

    async function seanimeFetch(url: string, opts: any = {}) {
        const timeoutMs = (opts.timeout ?? 20) * 1000
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)

        try {
            const headers: Record<string, string> = {
                "User-Agent":
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                ...(opts.headers ?? {}),
            }

            const resp = await globalThis.fetch(url, {
                method: opts.method ?? "GET",
                headers,
                body: opts.body,
                redirect: opts.redirect ?? "follow",
                signal: controller.signal,
            })

            const bodyText = await resp.text()
            const flatHeaders: Record<string, string> = {}
            const rawHeaders: Record<string, string[]> = {}
            resp.headers.forEach((v, k) => {
                flatHeaders[k] = v
                flatHeaders[k.toLowerCase()] = v
                rawHeaders[k] = [v]
            })

            const cookies: Record<string, string> = {}
            const setCookies: string[] =
                typeof (resp.headers as any).getSetCookie === "function"
                    ? (resp.headers as any).getSetCookie()
                    : resp.headers.get("set-cookie")
                      ? [resp.headers.get("set-cookie")!]
                      : []
            for (const sc of setCookies) {
                const pair = sc.split(";")[0]
                const eqIdx = pair.indexOf("=")
                if (eqIdx > 0) {
                    cookies[pair.slice(0, eqIdx).trim()] = pair.slice(eqIdx + 1).trim()
                }
            }

            return {
                status: resp.status,
                statusText: resp.statusText,
                method: opts.method ?? "GET",
                rawHeaders,
                ok: resp.ok,
                url: resp.url || url,
                headers: flatHeaders,
                cookies,
                redirected: resp.redirected,
                contentType: resp.headers.get("content-type") ?? "",
                contentLength: Number(resp.headers.get("content-length") ?? bodyText.length),
                text: () => bodyText,
                json: () => JSON.parse(bodyText),
            }
        } finally {
            clearTimeout(timer)
        }
    }

    const $store = {
        set: (k: string, v: any) => storeMap.set(k, v),
        get: (k: string) => storeMap.get(k),
        getUnsafe: (k: string) => storeMap.get(k),
        has: (k: string) => storeMap.has(k),
        getOrSet: (k: string, fn: () => any) => {
            if (!storeMap.has(k)) storeMap.set(k, fn())
            return storeMap.get(k)
        },
        reset: () => storeMap.clear(),
        values: () => Array.from(storeMap.values()),
        getAll: () => Object.fromEntries(storeMap.entries()),
    }

    return {
        __isOffline__: false,
        fetch: seanimeFetch,
        LoadDoc,
        CryptoJS,
        Buffer,
        URL,
        URLSearchParams,
        FormData,
        console,
        $store,
        $getUserPreference: (key: string) => userPrefs[key],
        $clone: <T>(v: T): T => JSON.parse(JSON.stringify(v)),
        $sleep: (ms: number) => {
            const end = Date.now() + ms
            while (Date.now() < end) {}
        },
        setTimeout,
        clearTimeout,
        Date,
        Math,
        JSON,
        RegExp,
        Array,
        Object,
        String,
        Number,
        Boolean,
        Map,
        Set,
        Promise,
        Error,
        TypeError,
        RangeError,
        encodeURIComponent,
        decodeURIComponent,
        encodeURI,
        decodeURI,
        parseInt,
        parseFloat,
        isNaN,
        isFinite,
    }
}
