# ADR: Optional German in Payload Admin

## Status

| Date | Status |
| --- | --- |
| 22.12.2026 | Approved |

## Context

Editors need to find AI image disclosure next to editorial media in **Content & Media**. The requested labels are
**KI-Bildkennzeichnung** for German and **AI image disclosure** for English. Payload resolves navigation labels using
the Admin interface language. Its content-locale selector controls the content being edited.

## Decision

Offer German alongside English through Payload's built-in Admin language preference. English is the default fallback.
Use the language selected by the editor for the translated Payload interface and the disclosure label. Keep application
translations scoped to the label requested here. The language controls for the Admin interface and editorial content
remain independently selectable. The content-locale selector identifies the active locale without repeating its code
in field labels.

Keeping an English-only interface would make the German navigation label unreachable. Deriving it from the content
locale would relabel the menu whenever an editor switches the language of a document.

## Consequences

Editors who select German see Payload's built-in German chrome alongside application labels supplied in German.
Application labels with only English text still display in English. Payload publication and the public copy catalogs
continue to follow their separate language rules. This decision replaces only the English-only Admin rule in
[ADR 021](./021-adr-localization-source-ownership-and-readiness-governance.md),
[ADR 038](./038-adr-native-payload-locale-publication.md), [ADR 039](./039-adr-canonical-arb-ui-copy-catalogs.md), and
[ADR 041](./041-adr-shared-ui-copy-source-and-fallback.md).
