"use strict";
var __ext = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: !0 });
  }, __copyProps = (to, from, except, desc) => {
    if (from && typeof from == "object" || typeof from == "function")
      for (let key of __getOwnPropNames(from))
        !__hasOwnProp.call(to, key) && key !== except && __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: !0 }), mod);

  // src/providers/hanime/provider.ts
  var provider_exports = {};
  __export(provider_exports, {
    Provider: () => Provider
  });

  // src/shared/utils.ts
  var MOBILE_UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
  function getBaseUrl(defaultUrl) {
    try {
      let pref = $getUserPreference("baseUrl");
      if (pref && pref.trim().length > 0)
        return pref.trim().replace(/\/+$/, "");
    } catch (e) {
    }
    return defaultUrl.replace(/\/+$/, "");
  }
  function originOf(url) {
    let m = url.match(/^(https?:\/\/[^/?#]+)/i);
    return m ? m[1] : "";
  }
  function detectSourceType(url) {
    let lower = url.toLowerCase();
    return lower.includes(".m3u8") || lower.includes("/hls/") || lower.includes("mpegurl") ? "m3u8" : lower.includes(".mp4") || lower.includes(".mkv") || lower.includes(".webm") || lower.includes("videoplayback") || lower.includes("pixeldrain.com/api/file/") || lower.includes("drive.usercontent.google.com") || lower.includes("/public/download/") ? "mp4" : "unknown";
  }
  function qualityRank(quality) {
    let m = quality.match(/(\d{3,4})p/i);
    return m ? parseInt(m[1], 10) : quality.toLowerCase().includes("auto") ? 9999 : 0;
  }
  function toOrdinal(n) {
    let mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
    switch (n % 10) {
      case 1:
        return `${n}st`;
      case 2:
        return `${n}nd`;
      case 3:
        return `${n}rd`;
      default:
        return `${n}th`;
    }
  }
  function getSearchQueries(opts) {
    var _a, _b;
    let candidates = [], push = (q) => {
      if (!q) return;
      let trimmed = q.replace(/\s+/g, " ").trim();
      trimmed && !candidates.some((c) => c.toLowerCase() === trimmed.toLowerCase()) && candidates.push(trimmed);
    };
    push(opts.query), opts.query || ((_a = opts.media) != null && _a.romajiTitle && push(opts.media.romajiTitle), (_b = opts.media) != null && _b.englishTitle && push(opts.media.englishTitle));
    let base = candidates[0];
    if (base) {
      let ordMatch = base.match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i);
      ordMatch && push(base.replace(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i, `Season ${ordMatch[1]}`));
      let seasonMatch = base.match(/\bseason\s+(\d+)\b/i);
      if (seasonMatch) {
        let n = parseInt(seasonMatch[1], 10);
        isNaN(n) || push(base.replace(/\bseason\s+\d+\b/i, `${toOrdinal(n)} Season`));
      }
      let stripped = base.replace(/\b(?:\d+(?:st|nd|rd|th)\s+season|season\s+\d+|part\s+\d+|cour\s+\d+|final\s+season|the\s+final\s+season)\b/gi, "").replace(/\b(?:S\d+|II|III|IV|V)\s*$/i, "").replace(/[:\-–—]+\s*$/, "").replace(/\s+/g, " ").trim();
      stripped && stripped.length >= 3 && push(stripped);
      let cleaned = base.replace(/[^a-zA-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
      cleaned && cleaned.length >= 3 && push(cleaned);
    }
    return candidates;
  }
  function deduplicateVideoSources(sources) {
    let seenUrls = /* @__PURE__ */ new Set(), qualityCounts = {}, result = [];
    for (let src of sources) {
      if (!src.url || !src.url.startsWith("http") || seenUrls.has(src.url)) continue;
      seenUrls.add(src.url);
      let baseQuality = (src.quality || "auto").trim() || "auto", count = (qualityCounts[baseQuality] || 0) + 1;
      qualityCounts[baseQuality] = count;
      let uniqueQuality = count === 1 ? baseQuality : `${baseQuality} (${count})`;
      result.push({
        url: src.url,
        type: src.type || detectSourceType(src.url),
        quality: uniqueQuality,
        label: src.label,
        subtitles: Array.isArray(src.subtitles) ? src.subtitles : []
      });
    }
    return result.sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality)), result;
  }

  // src/shared/extractors.ts
  function resolveRelativeUrl(url, base) {
    return url.startsWith("http://") || url.startsWith("https://") ? url : url.startsWith("//") ? "https:" + url : url.startsWith("/") ? originOf(base) + url : base.replace(/[?#].*$/, "").replace(/[^/]+$/, "") + url;
  }
  async function expandM3u8(masterUrl, headers, labelPrefix = "") {
    let prefix = labelPrefix ? `${labelPrefix} - ` : "", sources = [];
    try {
      let res = await fetch(masterUrl, { headers });
      if (res.ok) {
        let text = await res.text();
        if (text.includes("#EXT-X-STREAM-INF")) {
          sources.push({
            url: masterUrl,
            type: "m3u8",
            quality: `${prefix}auto`,
            subtitles: []
          });
          let lines = text.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            let line = lines[i].trim();
            if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
            let nextLine = (lines[i + 1] || "").trim();
            if (!nextLine || nextLine.startsWith("#")) continue;
            let resMatch = line.match(/RESOLUTION=\d+x(\d+)/i), height = resMatch ? `${resMatch[1]}p` : "auto", variantUrl = resolveRelativeUrl(nextLine, masterUrl);
            sources.push({
              url: variantUrl,
              type: "m3u8",
              quality: `${prefix}${height}`,
              subtitles: []
            });
          }
          return deduplicateVideoSources(sources);
        }
      }
    } catch (e) {
    }
    return [
      {
        url: masterUrl,
        type: "m3u8",
        quality: `${prefix}auto`,
        subtitles: []
      }
    ];
  }

  // src/providers/hanime/provider.ts
  var DEFAULT_URL = "https://hanime.tv", API_BASE = "https://guest.freeanimehentai.net/api/v11", Provider = class {
    baseUrl() {
      return getBaseUrl(DEFAULT_URL);
    }
    headers(base) {
      return {
        "User-Agent": MOBILE_UA,
        Referer: `${base}/`,
        Origin: `${base}/`
      };
    }
    getSettings() {
      return {
        episodeServers: ["default"],
        supportsDub: !1
      };
    }
    async getSearchCatalog(base) {
      let cacheKey = "hanime_catalog", cacheTimeKey = "hanime_catalog_time";
      try {
        let cached = $store.get(cacheKey), time = $store.get(cacheTimeKey) || 0;
        if (Array.isArray(cached) && cached.length > 0 && Date.now() - time < 36e5)
          return cached;
      } catch (e) {
      }
      try {
        let res = await fetch(`${API_BASE}/search_hvs`, {
          headers: this.headers(base),
          timeout: 60
        });
        if (!res.ok) return [];
        let parsed = await res.json(), list = Array.isArray(parsed == null ? void 0 : parsed.data) ? parsed.data : Array.isArray(parsed) ? parsed : [];
        if (list.length > 0)
          try {
            $store.set(cacheKey, list), $store.set(cacheTimeKey, Date.now());
          } catch (e) {
          }
        return list;
      } catch (e) {
        return [];
      }
    }
    async search(opts) {
      let base = this.baseUrl(), catalog = await this.getSearchCatalog(base);
      if (catalog.length === 0) return [];
      let queries = getSearchQueries(opts);
      for (let q of queries) {
        let lower = q.toLowerCase(), matched = [];
        for (let item of catalog) {
          let name = String((item == null ? void 0 : item.name) || ""), slug = String((item == null ? void 0 : item.slug) || ""), searchTitles = String((item == null ? void 0 : item.search_titles) || "");
          if (!(!name || !slug) && (name.toLowerCase().includes(lower) || searchTitles.toLowerCase().includes(lower) || slug.toLowerCase().includes(lower)) && (matched.push({
            id: slug,
            title: name,
            url: `${base}/videos/hentai/${slug}`,
            subOrDub: "sub"
          }), matched.length >= 50))
            break;
        }
        if (matched.length > 0) return matched;
      }
      return [];
    }
    async findEpisodes(id) {
      let base = this.baseUrl(), slug = id.replace(/\/+$/, "").split("/").pop() || id, url = `${base}/videos/hentai/${slug}`, title = slug;
      try {
        let found = (await this.getSearchCatalog(base)).find((x) => String(x == null ? void 0 : x.slug) === slug);
        found != null && found.name && (title = String(found.name));
      } catch (e) {
      }
      return [{ id: slug, number: 1, url, title }];
    }
    async findEpisodeServer(episode, _server) {
      var _a;
      let base = this.baseUrl(), slug = episode.id.replace(/\/+$/, "").split("/").pop() || episode.id, pageUrl = `${base}/videos/hentai/${slug}`, reqHeaders = this.headers(base);
      try {
        let res = await fetch(`${API_BASE}/video?id=${encodeURIComponent(slug)}`, {
          headers: reqHeaders
        });
        if (res.ok) {
          let data = await res.json(), servers = ((_a = data == null ? void 0 : data.videos_manifest) == null ? void 0 : _a.servers) || [], sources = [];
          for (let srv of servers) {
            let streams = (srv == null ? void 0 : srv.streams) || [];
            for (let st of streams) {
              let streamUrl = String((st == null ? void 0 : st.url) || "").trim();
              if (!streamUrl.startsWith("http")) continue;
              let height = st != null && st.height ? `${st.height}p` : "auto";
              sources.push({
                url: streamUrl,
                type: "m3u8",
                quality: height,
                subtitles: []
              });
            }
          }
          let deduped = deduplicateVideoSources(sources);
          if (deduped.length > 0)
            return {
              server: _server === "default" ? "default" : _server,
              headers: reqHeaders,
              videoSources: deduped
            };
        }
      } catch (e) {
      }
      if (typeof ChromeDP != "undefined") {
        let browser = null;
        try {
          browser = await ChromeDP.newBrowser({ timeout: 55, headless: !0 });
          let streamUrl = "", capturedHeaders = {};
          await browser.executeCDP("Network.enable", {}), browser.listenTarget((ev) => {
            var _a2;
            let req = (_a2 = ev == null ? void 0 : ev.params) == null ? void 0 : _a2.request, url = req == null ? void 0 : req.url;
            !streamUrl && url && (/\.m3u8(\?|$)/i.test(url) || url.includes("hanime.tv/hls/")) && (streamUrl = url, req.headers && typeof req.headers == "object" && (req.headers["User-Agent"] && (capturedHeaders["User-Agent"] = req.headers["User-Agent"]), req.headers.Referer && (capturedHeaders.Referer = req.headers.Referer), req.headers.Origin && (capturedHeaders.Origin = req.headers.Origin)));
          }), await browser.navigate(pageUrl);
          let autoplayJs = `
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
                `;
          for (let i = 0; i < 20 && !streamUrl; i++) {
            try {
              await browser.evaluate(autoplayJs);
            } catch (e) {
            }
            await browser.sleep(1e3);
          }
          if (streamUrl) {
            let finalHeaders = {
              Referer: `${base}/`,
              ...capturedHeaders
            }, sources = await expandM3u8(streamUrl, finalHeaders);
            if (sources.length > 0)
              return {
                server: _server === "default" ? "default" : _server,
                headers: finalHeaders,
                videoSources: sources
              };
          }
        } catch (e) {
        } finally {
          if (browser)
            try {
              await browser.close();
            } catch (e) {
            }
        }
      }
      throw new Error(
        "Hanime stream manifest requires signed player session (ChromeDP headless Chrome is required in Seanime)."
      );
    }
  };
  return __toCommonJS(provider_exports);
})();
var Provider = __ext.Provider;
