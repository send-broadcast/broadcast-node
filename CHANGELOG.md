# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- `sequences.diagnostics(id)`: why subscribers do or do not get the sequence email, in one read,
  `GET /api/v1/sequences/{id}/diagnostics` (Broadcast 3.13).
- `broadcasts.diagnostics(id)`: why a broadcast is slow, stuck or failing (progress, pacing, errors, server room,
  an estimate and findings), `GET /api/v1/broadcasts/{id}/diagnostics` (Broadcast 3.13).
- `emailServers.usage(id)`: the hourly limit used by email type, room left per type, a provider block, what waits
  for room and findings, `GET /api/v1/email_servers/{id}/usage` (Broadcast 3.13).
- `channelHealth()` (`discovery.channelHealth()`): what is wrong in the channel; each finding names the diagnostics
  call to make next, `GET /api/v1/channel_health` (Broadcast 3.13).
- `sequences.listSubscribers` takes optional filters `status`, `step_id` and `waiting_for_room` (Broadcast 3.13),
  sent only when given.
- `broadcasts.rendered(id, { subscriber_id })`: the email as the send builds it (subject, preheader, html, text),
  with the merge tags run for one subscriber or the preview's sample values, `GET /api/v1/broadcasts/{id}/rendered`
  (Broadcast 3.14).
- `subscribers.engagement({ email | id, type, page })`: a subscriber's sends, opens, clicks, bounces, complaints and
  unsubscribes, newest first, `GET /api/v1/subscribers/engagement` (Broadcast 3.14). Types
  `SubscriberEngagementParams` and `SubscriberEngagementType`.
- `webhookEndpoints.retryDelivery(id, deliveryId)`: send a delivery's event again now, as a new delivery with the
  same event id, `POST /api/v1/webhook_endpoints/{id}/deliveries/{delivery_id}/retry` (Broadcast 3.14). Delivery
  items from `deliveries` now carry `webhook_event_id`.
- Sequence drafts (Broadcast 3.14): while subscribers are on a sequence, step writes go to an unpublished draft
  (warning `saved_to_draft`). `sequences.draft(id)` shows what publishing changes and who moves where,
  `GET /api/v1/sequences/{id}/draft`; `sequences.publish(id)` makes the draft live, `POST /api/v1/sequences/{id}/publish`
  (ValidationError with a code when it cannot); `sequences.discardDraft(id)` drops it, `DELETE /api/v1/sequences/{id}/draft`.
- `sequences.listSteps`, `getStep` and `get` (with `includeSteps`) take an optional `version` (`'live'` or `'draft'`,
  Broadcast 3.14), sent only when given. Type `SequenceStepVersion`. Sequences now carry `live`, `has_draft` and
  `published_at`; steps carry `draft`.

## [0.9.1] - 2026-11-17

### Fixed

- `sequences.addSubscriber` and `sequences.removeSubscriber` sent an unwrapped body (`{ email }`), and the server
  answered 400. The client now sends `{ subscriber: { email, first_name?, last_name? } }`. The call signatures do not
  change; a body that already has `subscriber` is sent as is.
- `broadcasts.create`/`update`, `sequences.create`/`update` and `sequences.createStep`/`updateStep` sent flat bodies,
  but the server reads `broadcast`, `sequence` and `sequence_step`. It dropped `taggify_list` (broadcasts, steps) and
  `email_headers` (broadcasts) without an error. The client now nests the attributes under `broadcast`, `sequence` and
  `sequence_step`. The call signatures do not change; a body that already has the wrapper key is sent as is.
- README: `sequences.create` example used `name`; the server field is `label` (`name` returns 400).

## [0.9.0] - 2026-11-11

### Added

- `client.channels()` (`client.discovery.channels()`): the channels the token can reach, `GET /api/v1/channels`
  (Broadcast 3.1). Every channel for an admin token, its own channel for a channel token, with `token_type`.

## [0.8.0] - 2026-11-07

### Removed

- **Breaking:** `client.migration` and the `COLLECTIONS` / `CollectionName`
  exports: `manifest`, the 19 export collections, `eachRecord` and
  `downloadFileAsset`. Broadcast 3 removes the `/api/migration/v1` export API.
  A server before 3.0 still serves it; stay on 0.7.x to keep using it.

## [0.7.0] - 2026-10-17

### Added

- `TRIGGER_FREQUENCIES` (and the `TriggerFrequency` type) includes `once_per_days` (Broadcast 2.49): the popup shows
  again after `trigger_settings.frequency_cookie_days` days, a whole number, 1 or
  more; blank means 30. The client still sends any word as it is, so nothing
  changes for a server before 2.49, which refuses the word with 422.

## [0.6.0] - 2026-10-16

### Added

- `client.channelSettings.get()` and `client.channelSettings.update(settings)`
  for `GET`/`PATCH /api/v1/channel/settings` (Broadcast 2.46.0): general,
  sender, unsubscribe page (with the privacy policy and legal notice links),
  confirmation page and opt-in forms (`opt_in_forms.match_brand_kit`) settings. Needs the new `channel_settings` permissions.
- `client.channelDesign.update(kit)` for `PATCH /api/v1/channel/design`
  (Broadcast 2.46.0): change the brand kit. Needs `channel_settings_write`.
  The logo is the `logo_url` of an image in the channel's file library.
- `client.fileAssets` for `/api/v1/file_assets` (Broadcast 2.48.0): `list`
  (`filter`, `limit`, `offset`), `get`, `upload` (multipart/form-data from a
  path, bytes or a Blob), `uploadBase64` (JSON body) and `delete`. Deleting a
  brand kit logo is a `ValidationError` (422). Needs the `file_assets`
  permissions. Adds the `FileAsset` types and `FILE_ASSET_CONTENT_TYPES`.

## [0.5.0] - 2026-10-10

### Added

- `email.send_delayed` and `broadcast.batch_completed` in `EVENT_TYPES` (and in
  `EMAIL_EVENTS` / `BROADCAST_EVENTS`), matching the server (Broadcast 2.43.0).
  `email.send_delayed` fires when a transactional email waits for room under
  its server's hourly limit.
- `excluded_segment_ids` on broadcasts, sequences and autopilots (typed on
  `AutopilotParams`): segments a send never reaches. The server refuses a
  segment that is both sent to and excluded with 422.
- `unsubscribed_at` on `SubscriberCreateParams`: creates a subscriber who has
  already unsubscribed, in one request, with any token. Before, the server
  ignored the field and a migration had to create, then unsubscribe.

- `TRIGGER_FREQUENCIES` and the `TriggerFrequency` type: the words
  `trigger_settings.frequency` accepts (`always`, `every_visit`,
  `once_per_session`, `once_per_day`, `once_per_week`, `once`).

### Changed

- Opt-in forms: the server now refuses an unknown `trigger_settings`
  frequency word with 422 (`ValidationError`). Before, it saved any word, and
  an unknown one showed the popup on every visit. The client still sends what
  it is given.

## [0.4.0] - 2026-10-06

### Added

- `client.topics` for `/api/v1/topics` (subscriber topics): `list`, `get`,
  `create`, `update`, `delete`, with a `TopicParams` type. Topics use the
  subscriber permissions. Broadcasts and sequences accept `topic_id`.
- `subscribers.update(email, attrs, { customDataMode: 'merge' })`: change only
  the custom_data keys sent; `null` deletes a key. The default stays replace.
- `subscriber.preferences_updated` webhook event type, in `SUBSCRIBER_EVENTS`
  and `EVENT_TYPES` (now 35).

## [0.3.0] - 2026-10-03

### Added

- `client.migration.unsubscribedEmails()` for
  `GET /api/migration/v1/unsubscribed_emails`, the channel's own suppression
  list; `eachRecord('unsubscribedEmails')` pages it. `suppressions` returns only
  the global suppression list, so an export needs both.

## [0.2.0] - 2026-09-25

### Added
- `subscribers.purged` and `subscribers.purge_failed` webhook event types, in
  `SUBSCRIBER_EVENTS` and `EVENT_TYPES` (now 34). A purge of the whole list
  sends one of these instead of a `subscriber.deleted` per subscriber.
- `client.channelDesign.get()` for `GET /api/v1/channel/design`: the token
  channel's resolved brand kit (colors, typography, layout, brand), read-only.
  Requires `templates_read`.
- `client.users`: full user management (list, get, create, update, deactivate,
  activate, delete), plus channel permissions (`channelPermissions`,
  `setChannelPermissions`, `removeChannelPermissions`,
  `bulkChannelPermissions`) and system permissions (`systemPermissions`,
  `updateSystemPermissions`). Requires an admin API token. Sudo users are
  read-only through this API, and sudo access can never be granted through it.
  `setChannelPermissions`/`bulkChannelPermissions` accept exactly one of
  `permissions`, `role`, or `presetId` and throw a `TypeError` otherwise.
- `BaseResource#httpPut`, following the existing `httpGet`/`httpPost`/
  `httpPatch`/`httpDelete` pattern, backing `setChannelPermissions`'s PUT.

## [0.1.0] - 2026-07-28

Published to npm as `@send-broadcast/sdk`. Verified from the registry: both the
ESM and CommonJS entry points load, all 18 migration methods survive bundling,
and the webhook signature is byte-identical to the Ruby, PHP and Python SDKs.

CI runs lint, typecheck and the suite on Node 22 and 24, and builds and
smoke-tests the published output on Node 18, 20, 22 and 24 — so the
`engines.node >= 18` floor is tested, not assumed.


First release. Feature parity with `broadcast-ruby` v0.3.0 — the reference
implementation — verified at **104/104 API operations** by the coverage report
in the `broadcast` repo.

### Transport
- Required explicit `host`, with `BROADCAST_HOST` / `BROADCAST_API_TOKEN` env
  fallbacks matching the Broadcast CLI's config keys
- Bearer auth, `User-Agent: broadcast-node/<version>`
- Response warnings surfaced, with `log` / `raise` / `ignore` modes
- `Idempotency-Key` request header and `Idempotency-Replayed` detection
- `X-RateLimit-*` parsing; 429 retry honouring `Retry-After`, bounded by
  `maxRetryDelay`
- Retries on timeout and 5xx with linear backoff; 422 is never retried
- Typed errors for 401/403/404/409/422/429/5xx
- Redirects followed on GET only, never across hosts — the request carries a
  bearer token and following would hand it to the redirect target
- Raw response path for `text/plain` (`/api/v1/skill`) and binary file assets
- Channel scoping via `broadcastChannelId` and `withChannel()`
- Debug logging that never emits credentials or request bodies

### Resources
Subscribers, broadcasts (incl. statistics), sequences (incl. steps), segments,
templates, opt-in forms, email servers, webhook endpoints, transactionals,
autopilot, discovery, and the 20 migration/export operations.

### Non-negotiables carried over from the Ruby gem
- **Credential redaction guard** on email servers and autopilot, so a
  fetch-modify-save cannot overwrite a real credential with bullet characters
- Webhook HMAC-SHA256 verification with a 5-minute window and constant-time
  comparison
- No credentials or subscriber emails in debug output

### Notes
- Durations are milliseconds here; the Ruby gem uses seconds.
- Response metadata is read via `meta(result)` rather than accessors on the
  returned object. Broadcast returns body fields named `status` and `warnings`,
  which accessors would shadow. See the README.
