# NOVA

**Vanitas AI, Media & Anime Platform** — a free multi-tool workspace for AI chat streaming, image generation, image enhancement, multi-source search, media downloading, and anime discovery.

![NOVA](public/og-image.jpg)

---

## Features

| Module | Route | Description |
| --- | --- | --- |
| AI Studio | `/ai-studio` | Multi-provider streaming chat (Gemini, Free AI Qwen 7B, Nezuko) with image upload and bilingual EN/AR support. |
| Image Studio | `/image-studio` | Async text-to-image jobs with progress polling and private Supabase storage. |
| Image Enhancer | `/image-enhancer` | In-browser 4x upscaling, unsharp masking, noise reduction, and Gemini Auto-Tune. |
| Search | `/search` | Multi-source discovery across YouTube, Pinterest, and general web results. |
| Downloader | `/downloader` | Media header inspection and format discovery. |
| Watch | `/watch` | Embedded player for YouTube, Vimeo, Dailimotion, MP4, and HLS streams. |
| Anime Hub | `/anime` | AniList catalog with synopsis, episodes, scores, studios, and trailers. |
| Programmatic SEO | `/:lang/tools/:slug` | 39-language localized tool, model, category, docs, and guide pages. |

## Tech Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS 4, React Router 7, lucide-react
- **Backend:** Express 5, TypeScript, server-side SEO injection
- **Data:** Supabase (PostgreSQL + private storage), Firebase Auth
- **AI:** Google Gemini, free-tier provider gateway with automatic fallback
- **Quality:** PWA with offline support, 19 automated tests, ESLint + `tsc --noEmit`

## Getting Started

```bash
npm install
cp .env.example .env      # then fill in your keys
npm run dev               # http://localhost:3000
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Express + Vite dev server on port 3000 |
| `npm run build` | Build the production bundle into `dist/` |
| `npm start` | Run the production server (`NODE_ENV=production`) |
| `npm test` | Run the automated test suite |
| `npm run lint` | Type-check with `tsc --noEmit` and lint Firestore rules |

## Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable | Required | Purpose |
| --- | --- | --- |
| `APP_URL` | yes | Public origin used for canonical URLs, sitemaps, and OG tags |
| `GEMINI_API_KEY` | optional | Google Gemini chat, multimodal analysis, and AI SEO drafting |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | optional | Private `nova-assets` uploads, signed URLs, gateway and SEO tables |
| `ADMIN_EMAILS` | no | Comma-separated admin allowlist for RBAC consoles |
| `GSC_CLIENT_EMAIL` / `GSC_PRIVATE_KEY` | optional | Google Search Console service account |
| `NEZUKO_API_BASE_URL`, `FREE_AI_ENDPOINT` | no | Free AI provider endpoints |

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the full deployment checklist.

## Architecture

```
server.ts                 Express entry: API mounts, static serving, SSR SEO injection
server/routes/            chat, images, search, downloader, anime, supabase, gateway, seo
server/gateway/           Provider registry, fallback router, reliability, API tester
server/seo/               SEO engine, sitemap generator, SSR meta, audit, GSC integration
server/services/          Config, URL safety, Supabase, Nezuko, free AI services
src/pages/                Route-level React pages (lazy loaded)
src/components/           App shell, video player, PWA + offline components
shared/                   Cross-cutting types: languages (39 locales), video sources
supabase/migrations/      Database schema for the API gateway and SEO engine
tests/                    Node test runner suite
```

## SEO

NOVA ships with a measurable, server-side SEO engine:

- **SSR metadata injection** — unique title, description, canonical, robots, OpenGraph, Twitter Card, `og:image`, and `hreflang` alternates per route.
- **Structured data** — Schema.org `@graph` with `BreadcrumbList`, `SoftwareApplication`/`Article`, and `FAQPage`; fake ratings are rejected by validation.
- **Dynamic crawl artifacts** — `/robots.txt` and a `/sitemap.xml` index splitting core, tools, models, guides, and intl segments.
- **39-language internationalization** with correct `hreflang` and RTL handling for Arabic, Urdu, Persian, and Hebrew.
- **Internal scoring** — every page is scored out of 100 across 7 categories with explicit deductions.

Full details in [`docs/SEO.md`](docs/SEO.md).

## Testing

```bash
npm test
```

The suite covers secret redaction, rate limiting, circuit breaking, fallback rules, language registry validation, SEO scoring and sitemap output, SSR meta injection, provider health matrix, video source validation, and SSRF protection.

## License

Private — all rights reserved.
