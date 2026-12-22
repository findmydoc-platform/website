# Payload API routes

- Keep Payload authoritative. Reuse `src/access/**` helpers without duplicating role logic. Update permission-matrix tests and docs for access changes.
- Keep side effects in hooks or services. Preserve soft delete unless destructive behavior is explicitly required.
- Do not add Next.js routes under `/api/<payload-collection>/**` for managed collections such as `/api/forms/**`, `/api/pages/**` or `/api/posts/**`. Shadowing Payload REST at `src/app/(payload)/api/[...slug]/route.ts` can break Admin relation lookups and `PATCH /api/<collection>/<id>`.
- Use non-conflicting namespaces like `/api/auth/**`, `/api/form-bridge/**` or `/api/internal/**`. Exceptions require explicit justification, verification, explicit product/architecture approval, documentation in `docs/setup.md` and regression coverage for affected collection routes.
