# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

# ==============================================================================
# Base Stage
# ==============================================================================
FROM node:24-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
RUN corepack enable && corepack install --global pnpm@12.18.0
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ==============================================================================
# Stage 1: Install dependencies
# ==============================================================================
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN echo "node-linker=hoisted" > .npmrc
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --ignore-scripts

# ==============================================================================
# Stage 2: Prepare source and runtime dependencies shared by both images
# ==============================================================================
FROM base AS runtime-assets
ARG DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy"
ENV DATABASE_URL=${DATABASE_URL}
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
RUN node node_modules/playwright/cli.js install chromium
COPY . .

# Generate Prisma Client
# Node 26 breaks under QEMU arm64 (prisma/prisma#29464); keep Node 24 here
RUN pnpm exec prisma generate

# ==============================================================================
# Stage 3: Build the application
# ==============================================================================
FROM runtime-assets AS build-cache
ARG RUSUTSU_CSP_ENFORCE="false"
# NEXT_PUBLIC_* はビルド時にインライン化されるため，build stage で ENV にして pnpm build に渡す。
# 既定値は持たず，未渡し（空）は appOrigin.ts / basePath.ts でビルドを失敗させる。
ARG NEXT_PUBLIC_BASE_PATH
ARG NEXT_PUBLIC_APP_ORIGIN
ENV NEXT_PUBLIC_BASE_PATH=${NEXT_PUBLIC_BASE_PATH}
ENV NEXT_PUBLIC_APP_ORIGIN=${NEXT_PUBLIC_APP_ORIGIN}

# Build Next.js application
RUN --mount=type=cache,id=nextjs,target=/app/.next/cache RUSUTSU_CSP_ENFORCE="$RUSUTSU_CSP_ENFORCE" pnpm build

# Stage 4: Production app runner
FROM base AS runner

LABEL com.gelande-lab.image-cleanup="app"
LABEL org.opencontainers.image.source="https://github.com/babcs2035/gelande-lab"

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV TZ=Asia/Tokyo
ENV PLAYWRIGHT_BROWSERS_PATH=/home/nextjs/.cache/ms-playwright

# Install system dependencies
RUN apt-get update && apt-get install -y tzdata \
    && pnpm dlx playwright@1.65.0 install-deps chromium \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

RUN groupadd --system --gid 1001 nodejs && \
    useradd --system --uid 1001 --gid nodejs nextjs

# Copy standalone build
COPY --from=build-cache --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build-cache --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=build-cache --chown=nextjs:nodejs /app/prisma.config.ts ./
COPY --from=build-cache --chown=nextjs:nodejs /app/tsconfig.json ./
# Runtime CLI entry points need source files that Next's route tracer cannot
# discover (scheduler, YukiMagi, migrations, and explicit recovery importers).
COPY --from=build-cache --chown=nextjs:nodejs /app/scripts ./scripts
COPY --from=build-cache --chown=nextjs:nodejs /app/src/lib ./src/lib
COPY --from=build-cache --chown=nextjs:nodejs /app/src/server ./src/server
COPY --from=build-cache --chown=nextjs:nodejs /app/src/shared ./src/shared
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/course-recommendations/algorithm.ts ./src/features/course-recommendations/algorithm.ts
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/latest-status-mapping ./src/features/latest-status-mapping
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/resort-detail/utils/detailMetrics.ts /app/src/features/resort-detail/utils/courseStatusSummary.ts ./src/features/resort-detail/utils/
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/home/utils/operatingCounts.ts ./src/features/home/utils/operatingCounts.ts
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/resort-links/convert.ts /app/src/features/resort-links/model.ts /app/src/features/resort-links/linkTypes.json /app/src/features/resort-links/linkSources.json ./src/features/resort-links/
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/weather/weatherLinks.ts /app/src/features/weather/weatherLinksMigration.ts ./src/features/weather/
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/links/model.ts ./src/features/links/model.ts
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/lift/constants.ts ./src/features/lift/constants.ts
COPY --from=build-cache --chown=nextjs:nodejs /app/src/features/slope/constants.ts ./src/features/slope/constants.ts
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/scripts ./src/private/scripts
# Frozen sources for EXPLICIT one-time import/recovery. App startup never imports.
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/SkiAreaNameDict.json ./src/private/data/SkiAreaNameDict.json
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/SkiResortNameAliases.json ./src/private/data/SkiResortNameAliases.json
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/SkiResortLinks.json ./src/private/data/SkiResortLinks.json
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/SkiResortWeatherIds.json ./src/private/data/SkiResortWeatherIds.json
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/pass-programs/aliases.json ./src/private/data/pass-programs/aliases.json
# EV充電の管理画面で出す、近くの充電器の候補（buildEvChargerCandidates.py が作る）
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/ev-charging/admin-candidates.json ./src/private/data/ev-charging/admin-candidates.json
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/reviews ./src/private/data/reviews
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/latest_status_mapping ./src/private/data/resorts-temporary/latest_status_mapping
# Historical crawl results also support status-name mapping before the first DB result.
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/latest_data ./src/private/data/resorts-temporary/latest_data
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/lift_20m ./src/private/data/resorts-temporary/lift_20m
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/lift_before ./src/private/data/resorts-temporary/lift_before
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/lift_confirmed.json ./src/private/data/resorts-temporary/lift_confirmed.json
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/lift_detail ./src/private/data/resorts-temporary/lift_detail
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/slope_10m ./src/private/data/resorts-temporary/slope_10m
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/slope_10m_osm ./src/private/data/resorts-temporary/slope_10m_osm
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/slope_before ./src/private/data/resorts-temporary/slope_before
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/slope_before_osm ./src/private/data/resorts-temporary/slope_before_osm
COPY --from=build-cache --chown=nextjs:nodejs /app/src/private/data/resorts-temporary/slope_detail ./src/private/data/resorts-temporary/slope_detail
# Ticket validation uses the same Skill locally and in production.
COPY --from=build-cache --chown=nextjs:nodejs /app/.shared/skills/collect-ski-lift-ticket-pricing ./.shared/skills/collect-ski-lift-ticket-pricing
# Copy Playwright binaries
COPY --from=build-cache --chown=nextjs:nodejs /root/.cache/ms-playwright /home/nextjs/.cache/ms-playwright
# Copy full node_modules for Prisma CLI module resolution
# Prisma CLI needs @prisma/config and its transitive dependencies (c12, effect, etc.)
# Merge from a build mount to avoid overlay conflicts and duplicate image layers.
RUN --mount=type=bind,from=build-cache,source=/app/node_modules,target=/tmp/deps \
    cp -an /tmp/deps/. ./node_modules/

# Setup permissions. The crawler artifact directory is mounted as a persistent
# volume in production, so warning/failure DOMs survive container replacement.
RUN install -d -o nextjs -g nodejs .cache /pnpm /home/nextjs /home/nextjs/.cache \
    /app/var/crawler-artifacts /app/var/crawler-worker-artifacts /app/var/share-images

# Switch to non-root user
USER nextjs

# Verify the final image, including files not discoverable by Next's tracer.
# These commands do not connect to a DB or crawl any external website.
RUN node scripts/ops/check-runtime-files.ts && \
    node --conditions=react-server --import tsx --input-type=module --eval 'await Promise.all([import("./src/server/course-recommendations/projection.ts"), import("./src/private/scripts/crawlTourLinks.ts"), import("./src/private/scripts/crawlPassPrograms.ts")])' && \
    node --import tsx scripts/importCanonicalDataDocuments.ts --dry-run && \
    node --import tsx scripts/importSkiResortShortNames.ts --dry-run

EXPOSE 3000

CMD ["node", "scripts/ops/start-app.ts"]

# ==============================================================================
# Dedicated x64 crawler runtime
# ==============================================================================
FROM base AS crawler

LABEL com.gelande-lab.image-cleanup="crawler"
LABEL org.opencontainers.image.source="https://github.com/babcs2035/gelande-lab"

ENV NODE_ENV=production
ENV TZ=Asia/Tokyo
ENV PLAYWRIGHT_BROWSERS_PATH=/home/crawler/.cache/ms-playwright
ENV CRAWLER_ARTIFACT_ROOT=/app/var/crawler-artifacts
ENV COREPACK_HOME=/opt/crawler-corepack

RUN apt-get update && apt-get install -y --no-install-recommends tzdata util-linux \
    && pnpm dlx playwright@1.65.0 install-deps chromium \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

RUN groupadd --system --gid 1001 crawler && \
    useradd --system --uid 1001 --gid crawler --create-home crawler

COPY --from=runtime-assets --chown=crawler:crawler /app/package.json ./package.json
COPY --from=runtime-assets --chown=crawler:crawler /app/tsconfig.json ./tsconfig.json
COPY --from=runtime-assets --chown=crawler:crawler /app/scripts ./scripts
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/scripts ./src/private/scripts
COPY --from=runtime-assets --chown=crawler:crawler /app/src/lib ./src/lib
COPY --from=runtime-assets --chown=crawler:crawler /app/src/server ./src/server
COPY --from=runtime-assets --chown=crawler:crawler /app/src/shared ./src/shared
COPY --from=runtime-assets --chown=crawler:crawler /app/src/features ./src/features
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SkiAreaNameDict.json ./src/private/data/SkiAreaNameDict.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SkiResortNameAliases.json ./src/private/data/SkiResortNameAliases.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SkiResortLinks.json ./src/private/data/SkiResortLinks.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SkiResortWeatherIds.json ./src/private/data/SkiResortWeatherIds.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SkiResorts.json ./src/private/data/SkiResorts.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SurfSnowDict.json ./src/private/data/SurfSnowDict.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SnowForecastDict.json ./src/private/data/SnowForecastDict.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/SnowJapanToSnowForecastDict.json ./src/private/data/SnowJapanToSnowForecastDict.json
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/pass-programs ./src/private/data/pass-programs
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/maintenance ./src/private/data/maintenance
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/lift-ticket ./src/private/data/lift-ticket
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/lift-ticket-source ./src/private/data/lift-ticket-source
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/tour-links ./src/private/data/tour-links
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/resorts-temporary/latest_status_mapping ./src/private/data/resorts-temporary/latest_status_mapping
COPY --from=runtime-assets --chown=crawler:crawler /app/src/private/data/resorts-temporary/latest_data ./src/private/data/resorts-temporary/latest_data
COPY --from=runtime-assets --chown=crawler:crawler /app/.shared/skills ./.shared/skills
COPY --from=runtime-assets --chown=crawler:crawler /root/.cache/ms-playwright /home/crawler/.cache/ms-playwright
RUN --mount=type=bind,from=runtime-assets,source=/app/node_modules,target=/tmp/deps \
    cp -an /tmp/deps/. ./node_modules/ && \
    install -d -o crawler -g crawler /app/var/crawler-artifacts /pnpm && \
    corepack install --global pnpm@12.18.0 && pnpm --version && \
    chown -R crawler:crawler "$COREPACK_HOME" /pnpm

USER crawler

RUN pnpm --version && \
    node --import tsx scripts/crawler/cli.ts --help && \
    node --input-type=module --eval 'import { chromium } from "playwright"; const browser = await chromium.launch({ headless: true }); await browser.close();'

CMD ["node", "--import", "tsx", "scripts/crawler/cli.ts", "schedule"]

# Keep the default build target on the app image for existing build consumers.
FROM runner AS app-image
