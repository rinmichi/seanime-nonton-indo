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

  // src/providers/kuramanime/provider.ts
  var provider_exports = {};
  __export(provider_exports, {
    Provider: () => Provider
  });

  // src/shared/utils.ts
  var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36";
  function getBaseUrl(defaultUrl) {
    try {
      let pref = $getUserPreference("baseUrl");
      if (pref && pref.trim().length > 0)
        return pref.trim().replace(/\/+$/, "");
    } catch (e) {
    }
    return defaultUrl.replace(/\/+$/, "");
  }
  function fixUrl(url, baseUrl) {
    if (!url) return "";
    let u = url.trim();
    if (!u) return "";
    if (u.startsWith("http://") || u.startsWith("https://")) return u;
    if (u.startsWith("//")) return "https:" + u;
    let base = baseUrl.replace(/\/+$/, "");
    return u.startsWith("/") ? base + u : base + "/" + u;
  }
  function originOf(url) {
    let m = url.match(/^(https?:\/\/[^/?#]+)/i);
    return m ? m[1] : "";
  }
  function buildCookieHeader(cookies) {
    if (!cookies) return "";
    let parts = [];
    for (let k of Object.keys(cookies))
      k && cookies[k] !== void 0 && parts.push(`${k}=${cookies[k]}`);
    return parts.join("; ");
  }
  function formEncode(params) {
    let parts = [];
    for (let k of Object.keys(params))
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`);
    return parts.join("&");
  }
  function unescapeHtml(str) {
    return str.replace(/&quot;/g, '"').replace(/&apos;|&#0?39;|&#x27;/gi, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10))).replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  function decodeUnicodeEscapes(str) {
    return str.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\\//g, "/");
  }
  var BASE62_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  function encodeBase(num, radix) {
    if (radix <= 36) return num.toString(radix);
    if (num === 0) return "0";
    let n = num, res = "";
    for (; n > 0; )
      res = BASE62_ALPHABET[n % radix] + res, n = Math.floor(n / radix);
    return res;
  }
  function unpackPacker(html) {
    let regex = /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)\s*\{[\s\S]*?\}\s*\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])((?:\\.|(?!\5).)*)\5\s*\.split\s*\(\s*['"]\|['"]\s*\)/i, m = html.match(regex);
    if (!m) return null;
    let quote = m[1], payload = m[2].replace(new RegExp("\\\\" + quote, "g"), quote).replace(/\\\\/g, "\\"), radix = parseInt(m[3], 10), count = parseInt(m[4], 10), dict = m[6].split("|");
    if (isNaN(radix) || isNaN(count) || radix < 2 || radix > 62) return null;
    let map = {};
    for (let i = 0; i < count; i++) {
      let key = encodeBase(i, radix);
      map[key] = dict[i] && dict[i].length > 0 ? dict[i] : key;
    }
    return payload.replace(/\b[0-9a-zA-Z]+\b/g, (word) => word in map ? map[word] : word);
  }
  function detectSourceType(url) {
    let lower = url.toLowerCase();
    return lower.includes(".m3u8") || lower.includes("/hls/") || lower.includes("mpegurl") ? "m3u8" : lower.includes(".mp4") || lower.includes(".mkv") || lower.includes(".webm") || lower.includes("videoplayback") || lower.includes("pixeldrain.com/api/file/") || lower.includes("drive.usercontent.google.com") || lower.includes("/public/download/") ? "mp4" : "unknown";
  }
  function parseQualityLabel(text) {
    if (!text) return "unknown";
    let lower = text.toLowerCase();
    if (lower.includes("2160") || /\b4k\b/.test(lower)) return "2160p";
    if (lower.includes("1440") || lower.includes("quad") || lower.includes("ultra")) return "1440p";
    if (lower.includes("1080") || lower === "full") return "1080p";
    if (lower.includes("720") || lower === "hd") return "720p";
    if (lower.includes("540")) return "540p";
    if (lower.includes("480") || lower === "sd") return "480p";
    if (lower.includes("360") || lower === "low") return "360p";
    if (lower.includes("240") || lower === "lowest" || lower === "mobile") return "240p";
    let m = lower.match(/(\d{3,4})p/);
    return m ? `${m[1]}p` : "unknown";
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
  function normalizeEpisodes(raw) {
    let seen = /* @__PURE__ */ new Set(), valid = [];
    for (let ep of raw) {
      if (!ep.id || !ep.url || seen.has(ep.id)) continue;
      seen.add(ep.id);
      let num = Number.isFinite(ep.number) && ep.number > 0 ? Math.floor(ep.number) : 0;
      valid.push({ ...ep, number: num });
    }
    valid.sort((a, b) => a.number - b.number);
    let nextNum = 1, usedNums = /* @__PURE__ */ new Set();
    for (let ep of valid) {
      if (ep.number <= 0 || usedNums.has(ep.number)) {
        for (; usedNums.has(nextNum); ) nextNum++;
        ep.number = nextNum;
      }
      usedNums.add(ep.number), ep.number >= nextNum && (nextNum = ep.number + 1);
    }
    return valid.sort((a, b) => a.number - b.number), valid;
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
  async function extractDailymotion(url, label = "") {
    var _a, _b, _c;
    try {
      let m = url.match(/(?:video=|dai\.ly\/|\/video\/)([A-Za-z0-9]+)/);
      if (!m) return null;
      let id = m[1], metaRes = await fetch(`https://www.dailymotion.com/player/metadata/video/${id}`, {
        headers: {
          "User-Agent": BROWSER_UA,
          Referer: "https://geo.dailymotion.com/"
        }
      });
      if (!metaRes.ok) return null;
      let meta = await metaRes.json();
      if (!meta || meta.error) return null;
      let m3u8 = (_c = (_b = (_a = meta == null ? void 0 : meta.qualities) == null ? void 0 : _a.auto) == null ? void 0 : _b[0]) == null ? void 0 : _c.url;
      if (!m3u8) return null;
      let headers = {
        Referer: "https://www.dailymotion.com/",
        "User-Agent": BROWSER_UA
      }, sources = await expandM3u8(m3u8, headers, label);
      return sources.length === 0 ? null : {
        server: "dailymotion",
        headers,
        videoSources: sources
      };
    } catch (e) {
      return null;
    }
  }
  async function extractOkru(url, label = "") {
    try {
      let res = await fetch(url, { headers: { "User-Agent": BROWSER_UA } });
      if (!res.ok) return null;
      let optMatch = (await res.text()).match(/data-options=["']([^"']+)["']/);
      if (!optMatch) return null;
      let root = JSON.parse(unescapeHtml(optMatch[1])), flashvars = root == null ? void 0 : root.flashvars;
      if (!flashvars) return null;
      let metadata = typeof flashvars.metadata == "string" ? JSON.parse(flashvars.metadata) : flashvars.metadata;
      if (!metadata) return null;
      let headers = {
        Referer: "https://ok.ru/",
        "User-Agent": BROWSER_UA
      }, prefix = label ? `${label} - ` : "", sources = [];
      if (metadata.hlsManifestUrl) {
        let hlsSources = await expandM3u8(metadata.hlsManifestUrl, headers, label);
        sources.push(...hlsSources);
      }
      if (Array.isArray(metadata.videos))
        for (let v of metadata.videos) {
          let videoUrl = v == null ? void 0 : v.url;
          if (typeof videoUrl != "string" || !videoUrl.startsWith("http")) continue;
          let q = parseQualityLabel((v == null ? void 0 : v.name) || "sd");
          sources.push({
            url: videoUrl,
            type: "mp4",
            quality: `${prefix}${q}`,
            subtitles: []
          });
        }
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : { server: "okru", headers, videoSources: deduped };
    } catch (e) {
      return null;
    }
  }
  async function extractVidhide(url, referer, label = "") {
    try {
      let res = await fetch(url, {
        headers: {
          "User-Agent": BROWSER_UA,
          Referer: referer
        }
      });
      if (!res.ok) return null;
      let html = await res.text(), unpacked = unpackPacker(html) || html, texts = unpacked !== html ? [unpacked, html] : [html], m3u8Url;
      for (let text of texts) {
        let m1 = text.match(/['"]?file['"]?\s*:\s*['"]((?:[^'"\\]|\\.)*\.m3u8[^'"]*)['"]/i);
        if (m1) {
          m3u8Url = m1[1].replace(/\\\//g, "/");
          break;
        }
        let m2 = text.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i);
        if (m2) {
          m3u8Url = m2[0];
          break;
        }
        let m3 = text.match(/['"]file['"]\s*:\s*['"](https?:\/\/[^'"]+)['"]/i);
        if (m3 && !/\.(jpg|jpeg|png|webp|vtt|srt)/i.test(m3[1])) {
          m3u8Url = m3[1];
          break;
        }
      }
      if (!m3u8Url) return null;
      m3u8Url.startsWith("/") && (m3u8Url = originOf(url) + m3u8Url);
      let origin = originOf(url), headers = {
        Referer: url,
        Origin: origin,
        "User-Agent": BROWSER_UA
      }, sources = detectSourceType(m3u8Url) === "m3u8" ? await expandM3u8(m3u8Url, headers, label) : [{ url: m3u8Url, type: "mp4", quality: label ? `${label} - auto` : "auto", subtitles: [] }];
      return sources.length === 0 ? null : { server: "vidhide", headers, videoSources: sources };
    } catch (e) {
      return null;
    }
  }
  async function extractRumble(url, label = "") {
    try {
      let m = url.match(/(?:embed\/|v=)([a-zA-Z0-9]+)/);
      if (!m) return null;
      let videoId = m[1], res = await fetch(`https://rumble.com/embedJS/u3/?request=video&v=${videoId}`, {
        headers: { "User-Agent": BROWSER_UA }
      });
      if (!res.ok) return null;
      let data = await res.json(), ua = data == null ? void 0 : data.ua;
      if (!ua || typeof ua != "object") return null;
      let prefix = label ? `${label} - ` : "", sources = [], buckets = ua.mp4 || ua;
      for (let key of Object.keys(buckets)) {
        let val = buckets[key], streamUrl;
        if (Array.isArray(val) && typeof val[0] == "string" ? streamUrl = val[0] : val && typeof val == "object" && typeof val.url == "string" && (streamUrl = val.url), !streamUrl || !streamUrl.startsWith("http")) continue;
        let q = /^\d+$/.test(key) ? `${key}p` : parseQualityLabel(key);
        sources.push({
          url: streamUrl,
          type: detectSourceType(streamUrl) === "m3u8" ? "m3u8" : "mp4",
          quality: `${prefix}${q}`,
          subtitles: []
        });
      }
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : { server: "rumble", headers: { Referer: "https://rumble.com/" }, videoSources: deduped };
    } catch (e) {
      return null;
    }
  }
  async function extractPlaymogo(url, label = "") {
    try {
      let host = originOf(url) || "https://playmogo.com", res = await fetch(url, { headers: { "User-Agent": BROWSER_UA } });
      if (!res.ok) return null;
      let doc = await res.text(), titleQ = doc.match(/\[(\d+)[Pp]\]/), passMd5 = doc.match(/\/pass_md5\/([^/]+)\/([^/\s"')]+)/);
      if (!passMd5) return null;
      let videoBaseRes = await fetch(`${host}${passMd5[0]}`, {
        headers: { Referer: url, "User-Agent": BROWSER_UA }
      });
      if (!videoBaseRes.ok) return null;
      let videoBase = (await videoBaseRes.text()).trim();
      if (!videoBase.startsWith("http")) return null;
      let token = passMd5[2], expiry = String(Date.now() + 864e5), videoUrl = videoBase.endsWith("~") ? `${videoBase}${token}?token=${token}&expiry=${expiry}` : `${videoBase}?token=${token}&expiry=${expiry}`, q = titleQ ? `${titleQ[1]}p` : parseQualityLabel(videoUrl), quality = label ? `${label} - ${q}` : q;
      return {
        server: url.includes("playmogo") ? "playmogo" : "doodstream",
        headers: {
          Referer: host + "/",
          Origin: host,
          "User-Agent": BROWSER_UA
        },
        videoSources: [
          {
            url: videoUrl,
            type: "mp4",
            quality,
            subtitles: []
          }
        ]
      };
    } catch (e) {
      return null;
    }
  }
  async function extractRubyvid(url, referer, label = "") {
    try {
      let res = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Referer: referer }
      });
      if (!res.ok) return null;
      let page = await res.text(), m = (unpackPacker(page) || page).match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i) || page.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i);
      if (!m) return null;
      let origin = originOf(url) || "https://rubyvidhub.com", headers = {
        Referer: `${origin}/`,
        Origin: origin,
        "User-Agent": BROWSER_UA
      }, sources = await expandM3u8(m[1], headers, label);
      return sources.length === 0 ? null : { server: "rubyvid", headers, videoSources: sources };
    } catch (e) {
      return null;
    }
  }
  async function extractGDrive(url, label = "") {
    var _a, _b;
    let id = ((_a = url.match(/\/d\/([\w-]+)/)) == null ? void 0 : _a[1]) || ((_b = url.match(/[?&]id=([\w-]+)/)) == null ? void 0 : _b[1]);
    if (!id) return null;
    let direct = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
    return {
      server: "gdrive",
      headers: { "User-Agent": BROWSER_UA },
      videoSources: [
        {
          url: direct,
          type: "mp4",
          quality: label || "auto",
          subtitles: []
        }
      ]
    };
  }
  async function extractDTube(url, label = "") {
    var _a;
    let id = (_a = url.match(/[?&]v=([\w-]+)/)) == null ? void 0 : _a[1];
    if (!id) return null;
    let masterUrl = `https://nas1.d.tube/videos/${id}/master.m3u8`, headers = { Referer: "https://play.d.tube/", "User-Agent": BROWSER_UA }, sources = await expandM3u8(masterUrl, headers, label);
    return sources.length === 0 ? null : { server: "dtube", headers, videoSources: sources };
  }
  async function extractPixeldrain(url, qualityHint = "", label = "") {
    var _a;
    let id = (_a = url.match(/pixeldrain\.com\/(?:u|d|api\/file)\/([A-Za-z0-9]+)/i)) == null ? void 0 : _a[1];
    if (!id) return null;
    let q = parseQualityLabel(qualityHint), quality = label ? `${label} - ${q}` : q;
    return {
      server: "pixeldrain",
      headers: {
        Referer: "https://pixeldrain.com/",
        "User-Agent": BROWSER_UA
      },
      videoSources: [
        {
          url: `https://pixeldrain.com/api/file/${id}`,
          type: "mp4",
          quality,
          subtitles: []
        }
      ]
    };
  }
  async function extractKrakenfiles(url, qualityHint = "", label = "") {
    var _a;
    try {
      let pageUrl = url;
      if (!url.includes("/view/")) {
        let id = (_a = url.match(/\/(?:view|embed-video)\/([\da-zA-Z]+)/)) == null ? void 0 : _a[1];
        id && (pageUrl = `https://krakenfiles.com/embed-video/${id}`);
      }
      let res = await fetch(pageUrl, { headers: { "User-Agent": BROWSER_UA } });
      if (!res.ok) return null;
      let html = await res.text(), $ = LoadDoc(html), videoUrl = $('source[src*="krakencloud"]').attr("src") || $('source[type="video/mp4"]').attr("src") || $("video source").attr("src");
      if (!videoUrl) return null;
      videoUrl = fixUrl(videoUrl, "https://krakenfiles.com");
      let titleText = $("title").text() + " " + $("div.coin-name h1, div.file-name, h1").text() + " " + qualityHint + " " + videoUrl, q = parseQualityLabel(titleText), quality = label ? `${label} - ${q}` : q;
      return {
        server: "krakenfiles",
        headers: {
          Referer: pageUrl,
          "User-Agent": BROWSER_UA
        },
        videoSources: [
          {
            url: videoUrl,
            type: "mp4",
            quality,
            subtitles: []
          }
        ]
      };
    } catch (e) {
      return null;
    }
  }
  async function extractFiledon(url, qualityHint = "", label = "") {
    var _a, _b, _c;
    try {
      let slug = ((_a = url.match(/\/(?:view|embed|d|f)\/([A-Za-z0-9]+)/)) == null ? void 0 : _a[1]) || url.replace(/\/+$/, "").split("/").pop();
      if (!slug) return null;
      let embedUrl = `https://filedon.co/embed/${slug}`, res = await fetch(embedUrl, { headers: { "User-Agent": BROWSER_UA } });
      if (!res.ok) return null;
      let html = await res.text(), raw = LoadDoc(html)("[data-page]").attr("data-page");
      if (!raw) return null;
      let parsed = JSON.parse(unescapeHtml(raw)), props = parsed == null ? void 0 : parsed.props;
      if (!props) return null;
      let hls = (_b = props == null ? void 0 : props.media) == null ? void 0 : _b.hls_url, direct = props == null ? void 0 : props.url, streamUrl = hls || direct;
      if (!streamUrl || typeof streamUrl != "string") return null;
      let fileName = ((_c = props == null ? void 0 : props.files) == null ? void 0 : _c.name) || "", q = parseQualityLabel(`${qualityHint} ${fileName} ${streamUrl}`), headers = { Referer: embedUrl, "User-Agent": BROWSER_UA }, sources = hls ? await expandM3u8(hls, headers, label) : [
        {
          url: streamUrl,
          type: "mp4",
          quality: label ? `${label} - ${q}` : q,
          subtitles: []
        }
      ];
      return sources.length === 0 ? null : { server: "filedon", headers, videoSources: sources };
    } catch (e) {
      return null;
    }
  }
  async function extractBerkasdrive(url, referer, qualityHint = "", label = "") {
    try {
      if (url.includes("berkasdrive.com")) {
        let directUrl = url.replace("/hal/download/", "/public/download/").replace("/hal/streaming/", "/public/download/"), q = parseQualityLabel(qualityHint || url);
        return {
          server: "berkasdrive",
          headers: { Referer: referer, "User-Agent": BROWSER_UA },
          videoSources: [
            {
              url: directUrl,
              type: "mp4",
              quality: label ? `${label} - ${q}` : q,
              subtitles: []
            }
          ]
        };
      }
      if (url.includes("dlgan.halahgan.com") || url.includes("id=")) {
        let idMatch = url.match(/[?&]id=([^&]+)/);
        if (!idMatch) return null;
        let apiUrl = `https://dlgan.halahgan.com/streaming.php?id=${idMatch[1]}&proxy=1`, res = await fetch(apiUrl, { headers: { Referer: referer, "User-Agent": BROWSER_UA } });
        if (!res.ok) return null;
        let streamMatch = (await res.text()).match(/"stream_url"\s*:\s*"([^"]+)"/);
        if (!streamMatch) return null;
        let streamUrl = streamMatch[1].replace(/\\\//g, "/"), q = parseQualityLabel(qualityHint || url);
        return {
          server: "berkasdrive",
          headers: { Referer: apiUrl, "User-Agent": BROWSER_UA },
          videoSources: [
            {
              url: streamUrl,
              type: "mp4",
              quality: label ? `${label} - ${q}` : q,
              subtitles: []
            }
          ]
        };
      }
      return null;
    } catch (e) {
      return null;
    }
  }
  async function extractBlogger(url, referer, label = "") {
    var _a;
    try {
      let res = await fetch(url, {
        headers: {
          "User-Agent": BROWSER_UA,
          Referer: referer
        }
      });
      if (!res.ok) return null;
      let page = await res.text(), matches = decodeUnicodeEscapes(unescapeHtml(page)).match(/https:\/\/[a-z0-9.-]+\.googlevideo\.com\/videoplayback\?[^"'\s<>\\]+/g) || [], seenItags = /* @__PURE__ */ new Set(), prefix = label ? `${label} - ` : "", sources = [];
      for (let videoUrl of matches) {
        let itag = (_a = videoUrl.match(/[?&]itag=(\d+)/)) == null ? void 0 : _a[1];
        if (!itag || seenItags.has(itag)) continue;
        seenItags.add(itag);
        let q = `itag ${itag}`;
        itag === "18" ? q = "360p" : itag === "59" ? q = "480p" : itag === "22" ? q = "720p" : itag === "37" && (q = "1080p"), sources.push({
          url: videoUrl,
          type: "mp4",
          quality: `${prefix}${q}`,
          subtitles: []
        });
      }
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : {
        server: "blogger",
        headers: {
          "User-Agent": BROWSER_UA,
          Referer: "https://www.blogger.com/"
        },
        videoSources: deduped
      };
    } catch (e) {
      return null;
    }
  }
  async function extractBtube(url, referer, label = "") {
    var _a;
    try {
      let res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } });
      if (!res.ok) return null;
      let html = await res.text(), $ = LoadDoc(html), videoSrc = $("source[src]").attr("src") || $("video").attr("src");
      if (!videoSrc) return null;
      let itag = (_a = videoSrc.match(/[?&]itag=(\d+)/)) == null ? void 0 : _a[1], q = "auto";
      return itag === "18" ? q = "360p" : itag === "59" ? q = "480p" : itag === "22" ? q = "720p" : itag === "37" && (q = "1080p"), {
        server: "btube",
        headers: {
          Referer: "https://www.blogger.com/",
          "User-Agent": BROWSER_UA
        },
        videoSources: [
          {
            url: videoSrc,
            type: detectSourceType(videoSrc) === "m3u8" ? "m3u8" : "mp4",
            quality: label ? `${label} - ${q}` : q,
            subtitles: []
          }
        ]
      };
    } catch (e) {
      return null;
    }
  }
  async function extractXtwap(url, referer, label = "") {
    var _a, _b;
    try {
      let res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } });
      if (!res.ok) return null;
      let html = await res.text(), headers = { Referer: url, "User-Agent": BROWSER_UA }, sources = [], fileMatch = html.match(/"file"\s*:\s*"([^"]+)"/);
      if (fileMatch) {
        let masterUrl = fixUrl(fileMatch[1], originOf(url) || "https://xtwap.top");
        detectSourceType(masterUrl) === "m3u8" ? sources.push(...await expandM3u8(masterUrl, headers, label)) : sources.push({ url: masterUrl, type: "mp4", quality: label || "auto", subtitles: [] });
      }
      if (sources.length === 0) {
        let m3u8 = (_a = html.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i)) == null ? void 0 : _a[0];
        m3u8 && sources.push(...await expandM3u8(m3u8, headers, label));
      }
      let directSrc = (_b = html.match(/<source[^>]+src=["']([^"']+)["']/i)) == null ? void 0 : _b[1];
      directSrc && directSrc.startsWith("http") && sources.push({
        url: directSrc,
        type: "mp4",
        quality: label ? `${label} - direct` : "direct",
        subtitles: []
      });
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : { server: "cepat", headers, videoSources: deduped };
    } catch (e) {
      return null;
    }
  }
  async function extractUpbolt(url, referer, label = "") {
    var _a;
    try {
      let host = originOf(url);
      if (!host) return null;
      let code = (_a = url.split("?")[0].replace(/\/+$/, "").split("/").pop()) == null ? void 0 : _a.replace(/\.html$/i, "").split("-").pop();
      if (!code) return null;
      let res = await fetch(`${host}/dl`, {
        method: "POST",
        headers: {
          "User-Agent": BROWSER_UA,
          Origin: host,
          Referer: url,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: formEncode({
          op: "embed",
          file_code: code,
          auto: "1",
          referer: referer || ""
        })
      });
      if (!res.ok) return null;
      let page = await res.text(), unpacked = unpackPacker(page), texts = unpacked ? [unpacked, page] : [page], stream;
      for (let t of texts) {
        let m = t.match(/sources\s*:\s*\[\s*\{\s*["']?file["']?\s*:\s*["']([^"']+)["']/i);
        if (m) {
          stream = m[1].startsWith("//") ? "https:" + m[1] : m[1];
          break;
        }
      }
      if (!stream) return null;
      let headers = { Referer: `${host}/`, "User-Agent": BROWSER_UA }, sources = detectSourceType(stream) === "m3u8" ? await expandM3u8(stream, headers, label) : [{ url: stream, type: "mp4", quality: label || "auto", subtitles: [] }];
      return sources.length === 0 ? null : { server: "upbolt", headers, videoSources: sources };
    } catch (e) {
      return null;
    }
  }
  async function extractVkspeed(url, referer, label = "") {
    try {
      let res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } });
      if (!res.ok) return null;
      let html = await res.text(), unpacked = unpackPacker(html) || html, headers = { Referer: "https://vkspeed.com/", "User-Agent": BROWSER_UA }, sources = [], mp4s = unpacked.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/gi) || [];
      for (let mp4 of mp4s)
        sources.push({
          url: mp4,
          type: "mp4",
          quality: label ? `${label} - ${parseQualityLabel(mp4)}` : parseQualityLabel(mp4),
          subtitles: []
        });
      let m3u8s = unpacked.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/gi) || [];
      for (let m3u8 of m3u8s)
        sources.push(...await expandM3u8(m3u8, headers, label));
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : { server: "vkspeed", headers, videoSources: deduped };
    } catch (e) {
      return null;
    }
  }
  async function extractStreampoi(url, referer, label = "") {
    try {
      let targetUrl = url.replace(/\/\/stmpoi\.com\b/i, "//streampoi.com"), res = await fetch(targetUrl, { headers: { "User-Agent": BROWSER_UA, Referer: referer } });
      if (!res.ok) return null;
      let html = await res.text(), unpacked = unpackPacker(html), texts = unpacked ? [unpacked, html] : [html], fileUrl;
      for (let t of texts) {
        let m1 = t.match(/sources\s*:\s*\[\s*\{\s*["']?file["']?\s*:\s*["']([^"']+)["']/i);
        if (m1) {
          fileUrl = m1[1];
          break;
        }
        let m2 = t.match(/["']?file["']?\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i);
        if (m2) {
          fileUrl = m2[1];
          break;
        }
      }
      if (!fileUrl) return null;
      let origin = originOf(targetUrl) || "https://streampoi.com", headers = { Referer: targetUrl, Origin: origin, "User-Agent": BROWSER_UA }, sources = detectSourceType(fileUrl) === "m3u8" ? await expandM3u8(fileUrl, headers, label) : [{ url: fileUrl, type: "mp4", quality: label || "auto", subtitles: [] }];
      return sources.length === 0 ? null : { server: "streampoi", headers, videoSources: sources };
    } catch (e) {
      return null;
    }
  }
  async function extractMp4Upload(url, label = "") {
    var _a, _b;
    try {
      let embedUrl = url.includes("embed-") ? url : url.replace(/mp4upload\.com\/([a-zA-Z0-9]+)/, "mp4upload.com/embed-$1.html"), res = await fetch(embedUrl, {
        headers: { "User-Agent": BROWSER_UA, Referer: "https://www.mp4upload.com/" }
      });
      if (!res.ok) return null;
      let html = await res.text(), unpacked = unpackPacker(html) || html, src = ((_a = unpacked.match(/player\.src\(\s*\{[^}]*src\s*:\s*["']([^"']+)["']/i)) == null ? void 0 : _a[1]) || ((_b = unpacked.match(/src\s*:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i)) == null ? void 0 : _b[1]);
      return src ? {
        server: "mp4upload",
        headers: { Referer: "https://www.mp4upload.com/", "User-Agent": BROWSER_UA },
        videoSources: [
          {
            url: src,
            type: "mp4",
            quality: label || parseQualityLabel(src),
            subtitles: []
          }
        ]
      } : null;
    } catch (e) {
      return null;
    }
  }
  async function extractYourUpload(url, label = "") {
    var _a;
    try {
      let res = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Referer: "https://www.yourupload.com/" }
      });
      if (!res.ok) return null;
      let file = (_a = (await res.text()).match(/file\s*:\s*['"](https?:\/\/[^'"]+)['"]/i)) == null ? void 0 : _a[1];
      return file ? {
        server: "yourupload",
        headers: { Referer: "https://www.yourupload.com/", "User-Agent": BROWSER_UA },
        videoSources: [
          {
            url: file,
            type: "mp4",
            quality: label || "auto",
            subtitles: []
          }
        ]
      } : null;
    } catch (e) {
      return null;
    }
  }
  async function extractGofile(url, label = "") {
    var _a, _b, _c;
    try {
      let id = (_a = url.match(/gofile\.io\/d\/([A-Za-z0-9]+)/i)) == null ? void 0 : _a[1];
      if (!id) return null;
      let accRes = await fetch("https://api.gofile.io/accounts", {
        method: "POST",
        headers: { "User-Agent": BROWSER_UA }
      });
      if (!accRes.ok) return null;
      let acc = await accRes.json(), token = (_b = acc == null ? void 0 : acc.data) == null ? void 0 : _b.token;
      if (!token) return null;
      let contentRes = await fetch(`https://api.gofile.io/contents/${id}?wt=4fd6sg89d7s6`, {
        headers: {
          "User-Agent": BROWSER_UA,
          Authorization: `Bearer ${token}`
        }
      });
      if (!contentRes.ok) return null;
      let content = await contentRes.json(), children = (_c = content == null ? void 0 : content.data) == null ? void 0 : _c.children;
      if (!children || typeof children != "object") return null;
      let sources = [];
      for (let k of Object.keys(children)) {
        let item = children[k];
        if (item != null && item.link && typeof item.link == "string") {
          let q = parseQualityLabel(item.name || "");
          sources.push({
            url: item.link,
            type: "mp4",
            quality: label ? `${label} - ${q}` : q,
            subtitles: []
          });
        }
      }
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : {
        server: "gofile",
        headers: {
          Cookie: `accountToken=${token}`,
          Referer: "https://gofile.io/",
          "User-Agent": BROWSER_UA
        },
        videoSources: deduped
      };
    } catch (e) {
      return null;
    }
  }
  async function extractVidara(url, referer, label = "") {
    var _a, _b;
    try {
      let res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Referer: referer } });
      if (res.ok) {
        let html = await res.text(), directM3u8 = ((_a = (unpackPacker(html) || html).match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i)) == null ? void 0 : _a[0]) || ((_b = html.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i)) == null ? void 0 : _b[0]);
        if (directM3u8) {
          let headers = { Referer: "https://vidara.to/", "User-Agent": BROWSER_UA }, sources = await expandM3u8(directM3u8, headers, label);
          if (sources.length > 0) return { server: "vidara", headers, videoSources: sources };
        }
      }
    } catch (e) {
    }
    if (typeof ChromeDP != "undefined") {
      let browser = null;
      try {
        browser = await ChromeDP.newBrowser({ timeout: 35, headless: !0 });
        let foundUrl = "";
        await browser.executeCDP("Network.enable", {}), browser.listenTarget((ev) => {
          var _a2, _b2;
          let reqUrl = (_b2 = (_a2 = ev == null ? void 0 : ev.params) == null ? void 0 : _a2.request) == null ? void 0 : _b2.url;
          !foundUrl && reqUrl && /\.m3u8(\?|$)/i.test(reqUrl) && (foundUrl = reqUrl);
        }), await browser.navigate(url);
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
                    `);
          } catch (e) {
          }
          await browser.sleep(1e3);
        }
        if (foundUrl) {
          let headers = { Referer: "https://vidara.to/", "User-Agent": BROWSER_UA }, sources = await expandM3u8(foundUrl, headers, label);
          if (sources.length > 0) return { server: "vidara", headers, videoSources: sources };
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
    return null;
  }
  async function extractWibufile(url, referer, label = "") {
    var _a, _b;
    try {
      let res = await fetch(url, { headers: { Referer: referer, "User-Agent": BROWSER_UA }, timeout: 10 });
      if (!res.ok) return null;
      let html = await res.text(), headers = { Referer: "https://wibufile.com/", "User-Agent": BROWSER_UA }, sources = [], apiMatch = html.match(/https?:\/\/api\.wibufile\.com\/[^"'\s<>]+/i);
      if (apiMatch)
        try {
          let apiRes = await fetch(apiMatch[0], { headers, timeout: 10 });
          if (apiRes.ok) {
            let data = await apiRes.json(), list = Array.isArray(data == null ? void 0 : data.sources) ? data.sources : [];
            for (let item of list) {
              let file = String((item == null ? void 0 : item.file) || (item == null ? void 0 : item.src) || "").trim();
              if (!file.startsWith("http")) continue;
              let q = parseQualityLabel((item == null ? void 0 : item.label) || label || file);
              sources.push({
                url: file,
                type: detectSourceType(file) === "m3u8" ? "m3u8" : "mp4",
                quality: label ? `${label} - ${q}` : q,
                subtitles: []
              });
            }
          }
        } catch (e) {
        }
      if (sources.length === 0) {
        let unpacked = unpackPacker(html) || html, m3u8 = (_a = unpacked.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i)) == null ? void 0 : _a[0];
        m3u8 && sources.push(...await expandM3u8(m3u8, headers, label));
        let mp4 = (_b = unpacked.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/i)) == null ? void 0 : _b[0];
        mp4 && sources.push({
          url: mp4,
          type: "mp4",
          quality: label ? `${label} - ${parseQualityLabel(mp4)}` : parseQualityLabel(mp4),
          subtitles: []
        });
      }
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : { server: "wibufile", headers, videoSources: deduped };
    } catch (e) {
      return null;
    }
  }
  async function extractGeneric(url, referer, label = "") {
    try {
      let directType = detectSourceType(url);
      if (directType === "m3u8") {
        let headers2 = { Referer: referer, "User-Agent": BROWSER_UA }, sources2 = await expandM3u8(url, headers2, label);
        return { server: "direct", headers: headers2, videoSources: sources2 };
      }
      if (directType === "mp4")
        return {
          server: "direct",
          headers: { Referer: referer, "User-Agent": BROWSER_UA },
          videoSources: [{ url, type: "mp4", quality: label || parseQualityLabel(url), subtitles: [] }]
        };
      let res = await fetch(url, { headers: { Referer: referer, "User-Agent": BROWSER_UA }, timeout: 8 });
      if (!res.ok) return null;
      let html = await res.text(), unpacked = unpackPacker(html), texts = unpacked ? [unpacked, html] : [html], origin = originOf(url), headers = { Referer: origin ? `${origin}/` : referer, "User-Agent": BROWSER_UA }, sources = [];
      for (let text of texts) {
        let m3u8Matches = text.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/gi) || [];
        for (let m of m3u8Matches)
          sources.push(...await expandM3u8(m, headers, label));
        let mp4Matches = text.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/gi) || [];
        for (let mp4 of mp4Matches)
          mp4.includes("preview") || mp4.includes("thumb") || sources.push({
            url: mp4,
            type: "mp4",
            quality: label ? `${label} - ${parseQualityLabel(mp4)}` : parseQualityLabel(mp4),
            subtitles: []
          });
        if (sources.length > 0) break;
      }
      let deduped = deduplicateVideoSources(sources);
      return deduped.length === 0 ? null : { server: "mirror", headers, videoSources: deduped };
    } catch (e) {
      return null;
    }
  }
  function classifyEmbedServer(rawUrl) {
    let lower = rawUrl.trim().toLowerCase();
    if (lower.includes("btube3.php")) return "btube";
    if (lower.includes("xtwap.top")) return "cepat";
    if (lower.includes("dailymotion.com") || lower.includes("dai.ly")) return "dailymotion";
    if (lower.includes("ok.ru")) return "okru";
    if (lower.includes("vidhide") || lower.includes("morencius.com") || lower.includes("minochinos.com") || lower.includes("bingezove.com") || lower.includes("filelions") || lower.includes("streamwish") || lower.includes("wishfast") || lower.includes("earnvid") || lower.includes("ryderjet") || lower.includes("hglink") || lower.includes("dhcplay") || lower.includes("movearnpre") || lower.includes("smoothpre"))
      return "vidhide";
    if (lower.includes("rumble.com")) return "rumble";
    if (lower.includes("playmogo.com")) return "playmogo";
    if (lower.includes("dood") || lower.includes("ds2play") || lower.includes("dsvplay")) return "doodstream";
    if (lower.includes("rubyvid") || lower.includes("streamruby")) return "rubyvid";
    if (lower.includes("drive.google.com")) return "gdrive";
    if (lower.includes("d.tube")) return "dtube";
    if (lower.includes("pixeldrain.com")) return "pixeldrain";
    if (lower.includes("krakenfiles.com")) return "krakenfiles";
    if (lower.includes("filedon.co")) return "filedon";
    if (lower.includes("berkasdrive.com") || lower.includes("dlgan.halahgan.com")) return "berkasdrive";
    if (lower.includes("blogger.com")) return "blogger";
    if (lower.includes("upbolt.")) return "upbolt";
    if (lower.includes("vkspeed.com")) return "vkspeed";
    if (lower.includes("streampoi.com") || lower.includes("stmpoi.com")) return "streampoi";
    if (lower.includes("vidara.to")) return "vidara";
    if (lower.includes("mp4upload.com")) return "mp4upload";
    if (lower.includes("yourupload.com")) return "yourupload";
    if (lower.includes("wibufile.com")) return "wibufile";
    if (lower.includes("gofile.io")) return "gofile";
    let directType = detectSourceType(rawUrl);
    return directType === "mp4" || directType === "m3u8" ? "direct" : "mirror";
  }
  async function resolveEmbedUrl(rawUrl, referer, options) {
    if (!rawUrl) return null;
    let url = rawUrl.trim().startsWith("//") ? "https:" + rawUrl.trim() : rawUrl.trim();
    if (!url.startsWith("http")) return null;
    let cls = classifyEmbedServer(url), label = (options == null ? void 0 : options.label) || "", qualityHint = (options == null ? void 0 : options.qualityHint) || "";
    switch (cls) {
      case "btube":
        return extractBtube(url, referer, label);
      case "cepat":
        return extractXtwap(url, referer, label);
      case "dailymotion":
        return extractDailymotion(url, label);
      case "okru":
        return extractOkru(url, label);
      case "vidhide":
        return extractVidhide(url, referer, label);
      case "rumble":
        return extractRumble(url, label);
      case "playmogo":
      case "doodstream":
        return extractPlaymogo(url, label);
      case "rubyvid":
        return extractRubyvid(url, referer, label);
      case "gdrive":
        return extractGDrive(url, label);
      case "dtube":
        return extractDTube(url, label);
      case "pixeldrain":
        return extractPixeldrain(url, qualityHint, label);
      case "krakenfiles":
        return extractKrakenfiles(url, qualityHint, label);
      case "filedon":
        return extractFiledon(url, qualityHint, label);
      case "berkasdrive":
        return extractBerkasdrive(url, referer, qualityHint, label);
      case "blogger":
        return extractBlogger(url, referer, label);
      case "upbolt":
        return extractUpbolt(url, referer, label);
      case "vkspeed":
        return extractVkspeed(url, referer, label);
      case "streampoi":
        return extractStreampoi(url, referer, label);
      case "vidara":
        return extractVidara(url, referer, label);
      case "mp4upload":
        return extractMp4Upload(url, label);
      case "yourupload":
        return extractYourUpload(url, label);
      case "wibufile":
        return extractWibufile(url, referer, label);
      case "gofile":
        return extractGofile(url, label);
      default:
        return extractGeneric(url, referer, label);
    }
  }
  function pickEpisodeServer(groups, requestedServer, defaultName = "default") {
    let valid = groups.filter((g) => g && g.videoSources.length > 0), target = (requestedServer || "default").toLowerCase(), mergedByServer = {}, order = [];
    for (let g of valid) {
      let key = g.server.toLowerCase();
      mergedByServer[key] ? mergedByServer[key].videoSources.push(...g.videoSources) : (mergedByServer[key] = {
        server: g.server,
        headers: { ...g.headers },
        videoSources: [...g.videoSources]
      }, order.push(key));
    }
    if (target !== "default") {
      let chosen = mergedByServer[target] || (target === "doodstream" ? mergedByServer.playmogo : void 0) || (target === "playmogo" ? mergedByServer.doodstream : void 0);
      if (chosen)
        return {
          server: requestedServer,
          headers: chosen.headers,
          videoSources: deduplicateVideoSources(chosen.videoSources)
        };
      throw new Error(`Server "${requestedServer}" not available for this episode.`);
    }
    if (order.length > 0) {
      let chosen = mergedByServer[order[0]];
      return {
        server: defaultName,
        headers: chosen.headers,
        videoSources: deduplicateVideoSources(chosen.videoSources)
      };
    }
    throw new Error(`No playable video sources found for server "${requestedServer}".`);
  }

  // src/providers/kuramanime/provider.ts
  var DEFAULT_URL = "https://v20.kuramanime.ing", AUTH_VALUE = "kJuHHkaqcBFXiGMHQf6bJw8YAyDcwGD8Ur", Provider = class {
    baseUrl() {
      return getBaseUrl(DEFAULT_URL);
    }
    headers(base, extra) {
      return {
        "User-Agent": BROWSER_UA,
        Referer: `${base}/`,
        ...extra || {}
      };
    }
    getSettings() {
      return {
        episodeServers: ["kuramadrive", "pixeldrain"],
        supportsDub: !1
      };
    }
    async search(opts) {
      let base = this.baseUrl(), queries = getSearchQueries(opts);
      for (let q of queries)
        try {
          let res = await fetch(`${base}/anime?search=${encodeURIComponent(q)}`, {
            headers: this.headers(base)
          });
          if (!res.ok) continue;
          let html = await res.text(), $ = LoadDoc(html), results = [], seen = /* @__PURE__ */ new Set();
          if ($("div.product__item").each((_, item) => {
            let a = item.find('a[href*="/anime/"]').first(), href = fixUrl(a.attr("href"), base).replace(/\/episode\/\d+.*$/, "");
            if (!href || seen.has(href)) return;
            let title = item.find(".product__item__text h5 a, h5 a, h5").first().text().trim() || item.find("a").last().text().trim();
            title && (seen.add(href), results.push({ id: href, title, url: href, subOrDub: "sub" }));
          }), results.length === 0 && $('div.anime__text a.anime__list__link, div.anime__text a[href*="/anime/"]').each((_, a) => {
            let href = fixUrl(a.attr("href"), base).replace(/\/episode\/\d+.*$/, ""), title = a.text().trim();
            !href || !title || seen.has(href) || (seen.add(href), results.push({ id: href, title, url: href, subOrDub: "sub" }));
          }), results.length > 0) return results;
        } catch (e) {
        }
      return [];
    }
    async findEpisodes(id) {
      let base = this.baseUrl(), currentUrl = fixUrl(id, base).replace(/\/episode\/.*$/, ""), raw = [], visited = /* @__PURE__ */ new Set();
      for (let page = 0; page < 30 && currentUrl && !visited.has(currentUrl); page++) {
        visited.add(currentUrl);
        let res = await fetch(currentUrl, { headers: this.headers(base) });
        if (!res.ok) break;
        let html = await res.text(), epHtml = LoadDoc(html)("a#episodeLists").first().attr("data-content") || "";
        if (!epHtml) break;
        let $ep = LoadDoc(epHtml);
        $ep('a[href*="/episode/"]').each((_, a) => {
          var _a;
          let epHref = a.attr("href"), epText = a.text().trim();
          if (!epHref || !epText || epText.includes("Terlama") || epText.includes("Terbaru")) return;
          let fullHref = fixUrl(epHref, base), epNum = parseInt(((_a = fullHref.match(/\/episode\/(\d+)/)) == null ? void 0 : _a[1]) || "", 10) || 0;
          raw.push({
            id: fullHref,
            number: epNum,
            url: fullHref,
            title: `Episode ${epNum || epText}`
          });
        });
        let nextPath = $ep("a.page__link__episode:has(i.fa-forward)").first().attr("href");
        currentUrl = nextPath ? fixUrl(nextPath, base) : "";
      }
      return normalizeEpisodes(raw);
    }
    async findEpisodeServer(episode, _server) {
      var _a;
      let base = this.baseUrl(), epUrl = fixUrl(episode.url || episode.id, base), requested = _server === "default" ? "kuramadrive" : _server, cacheKey = `kuramanime_groups:${epUrl}`;
      try {
        let cached = $store.get(cacheKey);
        if (cached && Date.now() - cached.ts < 12e4)
          return pickEpisodeServer(cached.groups, requested, "kuramadrive");
      } catch (e) {
      }
      let res = await fetch(epUrl, { headers: this.headers(base) });
      if (!res.ok) throw new Error(`Kuramanime failed to load episode (${res.status})`);
      let cookieHeader = buildCookieHeader(res.cookies), html = await res.text(), $ = LoadDoc(html), groups = [];
      try {
        let csrf = $('meta[name="csrf-token"]').first().attr("content") || "", kk = ((_a = html.match(/data-kk="([^"]+)"/)) == null ? void 0 : _a[1]) || "";
        if (csrf && kk) {
          let cfgRes = await fetch(`${base}/assets/js/${kk}.js`, {
            headers: this.headers(base, cookieHeader ? { Cookie: cookieHeader } : void 0)
          });
          if (cfgRes.ok) {
            let cfg = await cfgRes.text(), cfgValue = (key) => {
              var _a2;
              return ((_a2 = cfg.match(new RegExp(`${key}:\\s*'([^']+)'`))) == null ? void 0 : _a2[1]) || "";
            }, authParam = cfgValue("MIX_AUTH_ROUTE_PARAM"), pageTokenKey = cfgValue("MIX_PAGE_TOKEN_KEY"), serverKey = cfgValue("MIX_STREAM_SERVER_KEY"), fuckId = `${cfgValue("MIX_AUTH_KEY")}:${cfgValue("MIX_AUTH_TOKEN")}`;
            if (authParam && pageTokenKey && serverKey) {
              let chars = "abcdefghijklmnopqrstuvwxyz", reqId = "";
              for (let i = 0; i < 6; i++)
                reqId += chars[Math.floor(Math.random() * chars.length)];
              let tokenRes = await fetch(`${base}/assets/${authParam}`, {
                headers: this.headers(base, {
                  "X-Fuck-ID": fuckId,
                  "X-Request-ID": reqId,
                  "X-Request-Index": "0",
                  ...cookieHeader ? { Cookie: cookieHeader } : {}
                })
              });
              if (tokenRes.ok) {
                let token = (await tokenRes.text()).trim();
                if (token) {
                  let postUrl = `${epUrl}?${pageTokenKey}=${encodeURIComponent(token)}&${serverKey}=kuramadrive&page=1`, postRes = await fetch(postUrl, {
                    method: "POST",
                    headers: this.headers(base, {
                      Accept: "text/html, */*; q=0.01",
                      "Content-Type": "application/x-www-form-urlencoded",
                      "X-Requested-With": "XMLHttpRequest",
                      "X-CSRF-TOKEN": csrf,
                      Origin: base,
                      Referer: epUrl,
                      ...cookieHeader ? { Cookie: cookieHeader } : {}
                    }),
                    body: formEncode({ authorization: AUTH_VALUE })
                  });
                  if (postRes.ok) {
                    let postHtml = await postRes.text(), $post = LoadDoc(postHtml), kdSources = [];
                    $post("video source[src], source[src]").each((_, source) => {
                      let src = source.attr("src");
                      if (!src || !src.startsWith("http")) return;
                      let size = source.attr("size") || "", q = size ? `${size}p` : parseQualityLabel(src);
                      kdSources.push({
                        url: src,
                        type: src.includes(".m3u8") ? "m3u8" : "mp4",
                        quality: q,
                        subtitles: []
                      });
                    }), kdSources.length > 0 && groups.push({
                      server: "kuramadrive",
                      headers: { Referer: `${base}/`, "User-Agent": BROWSER_UA },
                      videoSources: deduplicateVideoSources(kdSources)
                    });
                    let pdSources = [], currentQ = "auto";
                    $post("#animeDownloadLink").first().children().each((_, el) => {
                      el.is("h6") ? currentQ = parseQualityLabel(el.text()) : el.find("a[href]").each((__, a) => {
                        var _a2;
                        let pdId = (_a2 = (a.attr("href") || "").match(/pixeldrain\.com\/[du]\/(\w+)/i)) == null ? void 0 : _a2[1];
                        pdId && pdSources.push({
                          url: `https://pixeldrain.com/api/file/${pdId}`,
                          type: "mp4",
                          quality: currentQ,
                          subtitles: []
                        });
                      });
                    }), pdSources.length > 0 && groups.push({
                      server: "pixeldrain",
                      headers: { Referer: "https://pixeldrain.com/", "User-Agent": BROWSER_UA },
                      videoSources: deduplicateVideoSources(pdSources)
                    });
                  }
                }
              }
            }
          }
        }
      } catch (e) {
      }
      if (groups.length === 0) {
        let iframes = [];
        $("iframe[src]").each((_, iframe) => {
          let src = iframe.attr("src");
          src && iframes.push(fixUrl(src, base));
        });
        let fallbackGroups = (await Promise.all(iframes.map((u) => resolveEmbedUrl(u, epUrl)))).filter((g) => g !== null);
        groups.push(...fallbackGroups);
      }
      if (groups.length > 0)
        try {
          $store.set(cacheKey, { ts: Date.now(), groups });
        } catch (e) {
        }
      return pickEpisodeServer(groups, requested, "kuramadrive");
    }
  };
  return __toCommonJS(provider_exports);
})();
var Provider = __ext.Provider;
