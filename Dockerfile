FROM node:20-alpine

RUN corepack enable && corepack prepare pnpm@latest --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile || pnpm install

COPY . .

# NEXT_PUBLIC_* vars must be set at build time (Next.js bakes them in)
ARG NEXT_PUBLIC_APP_MODE=self-hosted
ENV NEXT_PUBLIC_APP_MODE=$NEXT_PUBLIC_APP_MODE

RUN pnpm run build

EXPOSE 3000

# Railway injects $PORT at runtime — fall back to 3000 locally
CMD ["sh", "-c", "pnpm start -- -p ${PORT:-3000}"]
