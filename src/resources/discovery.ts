import { BaseResource } from './base.ts';

/**
 * Introspection endpoints. Built for agents and CLIs that need to discover what
 * a token can do before acting, and equally useful as a deploy-time smoke check.
 */
export class Discovery extends BaseResource {
  /** Token label, type (channel_scoped or admin_cross_channel), permissions, resolved channel. */
  whoami<T = any>(): Promise<T> {
    return this.httpGet<T>('/api/v1/whoami');
  }

  /**
   * Channel sender config, subscriber counts, and per-feature transmission
   * readiness. Worth calling before a send — readiness.broadcasts === false
   * means the channel has no usable email server or sender identity.
   */
  status<T = any>(): Promise<T> {
    return this.httpGet<T>('/api/v1/status');
  }

  /**
   * The channels this token can reach (Broadcast 3.1 or later): every channel
   * for an admin token, its own channel for a channel token. Returns
   * `token_type` and `channels` (each `id`, `name`, `slug`, `active`). An admin
   * token then names one with `broadcastChannelId` or `withChannel`. A plugin
   * developer token is refused.
   */
  channels<T = any>(): Promise<T> {
    return this.httpGet<T>('/api/v1/channels');
  }

  /**
   * What is wrong in the channel (Broadcast 3.13 or later). Each finding names
   * the diagnostics call to make next.
   */
  channelHealth<T = any>(): Promise<T> {
    return this.httpGet<T>('/api/v1/channel_health');
  }

  /** Full capability manifest: version, permissions, endpoint list, rate limit. */
  prime<T = any>(): Promise<T> {
    return this.httpGet<T>('/api/v1/prime');
  }

  /**
   * Plain-text agent skill manifest (Markdown with YAML front matter), including
   * the safety rules agents are expected to follow. Returns a string, not an
   * object — this endpoint serves text/plain.
   */
  skill(): Promise<string> {
    return this.client.request<string>('GET', '/api/v1/skill', null, { raw: true });
  }

  /**
   * This installation's own OpenAPI document, as YAML. Returns a string, not an
   * object — the endpoint serves application/yaml.
   *
   * The server URL inside the document is rewritten by the installation to the
   * host that served it, so the result feeds a client generator or an API
   * explorer without hand-editing. Preferable to a spec copied from elsewhere:
   * a 2.28 install serves the 2.28 surface, so it cannot drift from the routes
   * it describes.
   */
  openapi(): Promise<string> {
    return this.client.request<string>('GET', '/api/v1/openapi', null, { raw: true });
  }
}
