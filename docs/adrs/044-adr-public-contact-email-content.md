# ADR: Deliver public contact messages by email

## Status

| Name | Content |
| --- | --- |
| Version | 1.0 |
| Date | 30.11.2026 |
| Status | Approved |

## Context

The general contact form is available in Holding and Full. The team reads and handles these messages in the
`info@findmydoc.eu` mailbox. The CMS stores submissions for the shared form identified by the `public-contact` slug.
The Form Builder email action cannot establish delivery through the Website's operational mail path on its own.

[ADR 028](./028-adr-lettermint-for-transactional-email.md) limits product notifications to neutral text and protected
links. [ADR 031](./031-adr-transactional-email-technical-activation-gates.md) retains that boundary. A general contact
message is free text. It can contain personal or health-related information even though the separate patient inquiry
journey is the intended channel for clinic and treatment enquiries.

## Decision

The general contact form is an explicit exception to ADR 028's restriction on the email body. The dedicated contact
command may include the complete `message` field from a persisted `public-contact` submission. The recipient in
Production is the fixed team mailbox `info@findmydoc.eu`. Preview sends only synthetic submissions to a designated
test mailbox under the existing Preview recipient controls.

The command carries the submission identifier. Preparation reads the authoritative saved message and renders it as
literal user text in both HTML and plain text. The Website validates the message size before accepting it. It
preserves valid text and sends no silently shortened version. The template and sender control all headers, including
the subject. The visitor's name, address, attachments and other form fields are outside the email content. The
exception applies only to this form and recipient. Patient inquiries, conversations, moderation, and other product
emails continue to follow their existing contracts.

The Website uses the existing outbox, command-specific activation, fixed provider targets, delivery events, and
retry identity. One persisted submission identifies one logical delivery. The application preserves the prepared bytes
and idempotency key across ambiguous retries, then scrubs transient copies according to the existing retention rules.
The user's text stays out of operational logs, subjects, provider tags, and event metadata.

## Consequences

The contact submission is stored in Payload. During delivery the Website temporarily prepares a message, Lettermint
processes it, and the team mailbox receives the full message. Outbox scrubbing covers the Website's transient copy.
The provider and team mailbox have separate access and retention rules. The documented provider retention in ADR 028
and the mailbox handling, access, retention, and visitor-facing privacy information belong in the review of this actual
data flow. [Governance #396](https://github.com/findmydoc-platform/management/issues/396)

The command can be tested in Preview independently of the Production activation. Production delivery requires the
normal release and a controlled mailbox receipt check. The shared architecture tracks deployed and observed behavior
separately. [Website #2475](https://github.com/findmydoc-platform/website/issues/2475) · [Platform architecture #47](https://github.com/findmydoc-platform/platform-architecture/issues/47)

## Alternatives considered

- A neutral email with an authenticated CMS link keeps user text inside Payload and requires the team to open the CMS
  for each message.
- A generic Form Builder email adapter would let CMS-level recipient and message settings select the delivery path.
  The dedicated command keeps this exception and its activation bound to one form and one Production mailbox.
