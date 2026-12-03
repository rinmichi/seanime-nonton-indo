# Seanime Nonton Indo Extensions

Seanime **Online Streaming Provider** extensions for Indonesian-subbed anime, ported from [ExtremeBoyGG/nonton-indo](https://github.com/ExtremeBoyGG/nonton-indo) (CloudStream 3) using Seanime's [Core APIs](https://seanime.gitbook.io/seanime-extensions/seanime/core-apis).

---

## Quick Install in Seanime

### Option 1: One-Link Custom Marketplace (Recommended)
1. Open Seanime → **Extensions** → **Marketplace**
2. Set the custom Marketplace URL to:
   ```
   https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/marketplace.json
   ```
3. Browse and install any of the 11 providers directly with one click (icons and auto-updates included).

### Option 2: Install Individual Extensions
In Seanime go to **Extensions → Add Extension** and paste any raw manifest URL below:

#### Anime

| Provider | Default Site | Notes | Manifest URL |
|---|---|---|---|
| **AnimeIndo** | `anime-indo.lol` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-animeindo.json` |
| **Kuramanime** | `v20.kuramanime.ing` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-kuramanime.json` |
| **Kuronime** | `kuronime.sbs` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-kuronime.json` |
| **Nimegami** | `nimegami.id` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-nimegami.json` |
| **Oploverz** | `oploverz.ch` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-oploverz.json` |
| **Otakudesu** | `otakudesu.blog` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-otakudesu.json` |
| **Samehadaku** | `v2.samehadaku.how` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-samehadaku.json` |
| **Sokuja** | `x6.sokuja.uk` | TV & Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-sokuja.json` |
| **Animasu** | `animasuid.com` | Anime Movies | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-animasu.json` |

#### NSFW

| Provider | Default Site | Notes | Manifest URL |
|---|---|---|---|
| **Hanime** | `hanime.tv` | Uses Seanime ChromeDP | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-hanime.json` |
| **Nekopoi** | `nekopoi.care` | Hentai Sub Indo | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-nekopoi.json` |

> **Domain Changed?** Every extension exposes a **Base URL** setting in Seanime's Extension Settings so you can swap a site's mirror domain anytime without waiting for an update.

---

## Development

```bash
bun install
bun run typecheck
bun run build
bun run test              # test all 10 providers live
bun run test otakudesu    # test a single provider
```

Pushing changes under `src/` to `main` automatically runs GitHub Actions (`.github/workflows/build.yml`) to typecheck, rebuild `dist/` + `marketplace.json`, and commit the updated manifests.
