# pnpm security overrides and rationale

This document records the security-related version pins referenced from `package.json`.
JSON does not support comments, so we keep the rationale and evidence here for reviewers and future maintainers.

## Summary
- The actual enforced pins live in `pnpm.overrides` in `package.json`.
- The entries below explain why each pin exists and provide links to vendor advisories or release notes.

## Entries

### Email text conversion (`html-to-text>htmlparser2` -> `12.0.0`)
- Both `html-to-text@9.0.5` and `html-to-text@10.0.1` select parser versions that require `domutils@3`. Both converters use `parseDocument`. The scoped override selects a parser that supports `domutils@4`, and the lockfile resolves `4.1.2`. The security fixes start at `4.1.0`.
- Remove the override when both email renderers select a patched dependency tree on their own. Verify HTML and plain-text messages in the supported Node runtime before removing it.
- References:
  - https://github.com/advisories/GHSA-42h4-gpjh-8xhf
  - https://github.com/advisories/GHSA-67qx-9g9r-35qr
  - https://registry.npmjs.org/htmlparser2/12.0.0
  - https://registry.npmjs.org/domutils/4.1.2

### @modelcontextprotocol/sdk (`@modelcontextprotocol/sdk` -> `1.32.2`)
- Reason: `@payloadcms/plugin-mcp@3.97.0` and `mcp-handler@1.1.0` resolve the SDK at `1.32.2`, which contains the OAuth issuer binding fix for `GHSA-6qxp-vccf-f47h`.
- References:
  - https://github.com/advisories/GHSA-6qxp-vccf-f47h
  - https://registry.npmjs.org/mcp-handler/1.1.0

### Payload and Drizzle patches (`payload@3.97.0` and `@payloadcms/drizzle@3.97.0`)
- Reason: Transactional email and gallery uploads rely on native transaction error propagation and gallery failure provenance. Drizzle now propagates commit failures directly. The [local patches](../../patches/README.md) preserve gallery upload and rollback evidence. Payload requires `undici@7.30.1` directly.
- References:
  - https://github.com/advisories/GHSA-r488-j9vj-wx3q
  - https://github.com/payloadcms/payload/releases/tag/v3.97.0
  - https://registry.npmjs.org/payload/3.97.0

### esbuild (`esbuild@<0.28.1` -> `0.28.1`)
- Reason: `@esbuild-kit/core-utils@3.3.2` declares `esbuild@~0.18.20`. Without the range override, the graph restores vulnerable `esbuild@0.18.20` and resolves Vite's esbuild peer to an unsupported `0.25.12`.
- References:
  - https://registry.npmjs.org/@esbuild-kit/core-utils/3.3.2
  - https://registry.npmjs.org/vite/8.2.2
  - https://github.com/advisories/GHSA-67mh-4wv8-2f99

### Storybook and glob

The Storybook documentation plugin `@joshwooding/vite-plugin-react-docgen-typescript@0.7.0` requests `glob@^13.0.1`. Its scoped override selects `15.0.20` for [directory matching](https://github.com/advisories/GHSA-ph72-6qx5-m2gq), [literal path prefixes](https://github.com/advisories/GHSA-w4g8-mp59-hhc3), the [ignore pattern limit](https://github.com/advisories/GHSA-qxr8-q827-836c) and [absolute path fix](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). Remove the override when the plugin accepts a patched version.

The ranges declared by glob 15, TypeScript ESLint and ts-morph accept `minimatch@11.0.31` directly. The old pins forced [an affected version](https://github.com/advisories/GHSA-3924-r96c-gp9w).

### Stryker file selection

Stryker core 10.2.0 requests minimatch `~10.2.4`. The scoped override selects `11.0.31` to cover [compile time](https://github.com/advisories/GHSA-p9q2-3w37-w9wr), [pattern expansion](https://github.com/advisories/GHSA-g3hv-75wg-m249) and [literal escaping](https://github.com/advisories/GHSA-c859-jr93-m5j4). Remove it when Stryker accepts a patched version. Verify file selection and the registered mutation tests after upgrades.

### Preview toolbar

The toolbar's tinyhttp app uses `@tinyhttp/res@1.3.0`, which pins `@tinyhttp/send@1.3.0`. Override that edge to `2.2.6` for the [file path fix](https://github.com/advisories/GHSA-6j45-w2wp-gg6g). The toolbar uses status and JSON responses. Check both before removing this override when the upstream dependency changes.

### Query serialization in typed-rest-client

Stryker uses `typed-rest-client@2.3.1`, which pins `qs@6.15.1`. The scoped override selects `6.16.1` to handle [null array entries](https://github.com/advisories/GHSA-q8mj-m7cp-5q26) and [custom object properties](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw) during comma-separated query serialization. Recheck the override when the client changes its exact dependency.

### graphql-scalars (`@payloadcms/graphql@^3.97.0` -> `2.0.1`)
- Reason: Payload resolves `graphql-scalars@1.22.2` through an exact dependency. Version 2.0.1 contains the linear-time `PhoneNumber` scalar parser that fixes the high-severity regular-expression denial-of-service advisory. Payload uses the unchanged `DateTimeResolver` and `EmailAddressResolver` exports.
- References:
  - https://github.com/advisories/GHSA-x8rm-f576-gq67
  - https://github.com/graphql-hive/graphql-scalars/releases/tag/v2.0.1

### AWS S3 storage (`@payloadcms/storage-s3@^3.97.0` -> `@aws-sdk/lib-storage@3.1152.0`)
- Reason: The storage plugin accepts `lib-storage@3.1198.0`, which brings its own S3 client at ^3.1198.0. The scoped override keeps the upload helper on the application's existing `@aws-sdk/client-s3@3.1188.0`.
- References:
  - https://registry.npmjs.org/@payloadcms/storage-s3/3.97.0
  - https://registry.npmjs.org/@aws-sdk/lib-storage/3.1198.0

## Notes
- If you prefer the rationale next to the override entries, consider keeping this file in `.github/` or adding a PR template that references this page. `package.json` cannot contain comments.
