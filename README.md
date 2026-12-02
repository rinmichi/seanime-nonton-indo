# Seanime Nonton Indo Extensions

Seanime **Online Streaming Provider** extensions ported from [ExtremeBoyGG/nonton-indo](https://github.com/ExtremeBoyGG/nonton-indo) (CloudStream 3) using Seanime's [Core APIs](https://seanime.gitbook.io/seanime-extensions/seanime/core-apis).

---

## Quick Install in Seanime

### Option 1: One-Link Custom Marketplace (Recommended)
1. Open Seanime → **Extensions** → **Marketplace**
2. Click the Marketplace URL / settings button and set the custom marketplace URL to:
   ```
   https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/marketplace.json
   ```
3. Browse and install any of the 14 providers directly with one click (auto-updates included).

### Option 2: Install Individual Extensions
In Seanime go to **Extensions → Add Extension** and paste any raw manifest URL below:

#### Anime (Stable)

| Provider | Default Site | Manifest URL |
|---|---|---|
| **AnimeIndo** | `anime-indo.lol` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-animeindo.json` |
| **Anichin** | `anichin.moe` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-anichin.json` |
| **CA3D** | `ca3d.site` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-ca3d.json` |
| **Donghub** | `donghive.vip` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-donghub.json` |
| **Kuramanime** | `v20.kuramanime.ing` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-kuramanime.json` |
| **Nimegami** | `nimegami.id` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-nimegami.json` |
| **Otakudesu** | `otakudesu.blog` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-otakudesu.json` |
| **Sokuja** | `x6.sokuja.uk` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-sokuja.json` |
| **YunshanID** | `yunshanid.site` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-yunshanid.json` |

#### Anime (Development)

| Provider | Default Site | Manifest URL |
|---|---|---|
| **Animasu** | `animasuid.com` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-animasu.json` |
| **Kuronime** | `kuronime.sbs` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-kuronime.json` |
| **Oploverz** | `oploverz.ch` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-oploverz.json` |

#### NSFW

| Provider | Default Site | Manifest URL |
|---|---|---|
| **Hanime** | `hanime.tv` *(uses Seanime ChromeDP)* | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-hanime.json` |
| **Nekopoi** | `nekopoi.care` | `https://raw.githubusercontent.com/rinmichi/seanime-nonton-indo/main/dist/nonton-indo-nekopoi.json` |

> **Domain Changed?** Every extension exposes a **Base URL** setting in Seanime's Extension Settings so you can swap a site's mirror domain anytime without waiting for an update.

---

## Development

```bash
bun install
bun run typecheck
bun run build
bun run test              # test all 14 providers live
bun run test otakudesu    # test a single provider
```

Pushing changes under `src/` to `main` automatically runs GitHub Actions (`.github/workflows/build.yml`) to typecheck, rebuild `dist/` + `marketplace.json`, and commit the updated manifests.
