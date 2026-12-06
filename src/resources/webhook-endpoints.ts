import { BaseResource, type Id, type Params } from './base.ts';
import type { EventType } from '../webhook.ts';

export class WebhookEndpoints extends BaseResource {
  list<T = any>(params: Params = {}): Promise<T> {
    return this.httpGet<T>('/api/v1/webhook_endpoints', params);
  }

  get<T = any>(id: Id): Promise<T> {
    return this.httpGet<T>(`/api/v1/webhook_endpoints/${id}`);
  }

  /** The `secret` is returned once, on create, and never again. */
  create<T = any>(attrs: Params): Promise<T> {
    return this.httpPost<T>('/api/v1/webhook_endpoints', { webhook_endpoint: attrs });
  }

  update<T = any>(id: Id, attrs: Params): Promise<T> {
    return this.httpPatch<T>(`/api/v1/webhook_endpoints/${id}`, { webhook_endpoint: attrs });
  }

  delete<T = any>(id: Id): Promise<T> {
    return this.httpDelete<T>(`/api/v1/webhook_endpoints/${id}`);
  }

  /**
   * `EventType | (string & {})` rather than `EventType | string`: a plain
   * `string` in the union absorbs the literal type, so editors offered no
   * completions for the 37 known event names. The intersection keeps the
   * literals suggestible while still accepting any string, since the server
   * may learn new event types before this package does.
   */
  test<T = any>(id: Id, eventType: EventType | (string & {}) = 'test.webhook'): Promise<T> {
    return this.httpPost<T>(`/api/v1/webhook_endpoints/${id}/test`, { event_type: eventType });
  }

  deliveries<T = any>(id: Id, params: Params = {}): Promise<T> {
    return this.httpGet<T>(`/api/v1/webhook_endpoints/${id}/deliveries`, params);
  }

  /**
   * Sends a delivery's event again now, as a new delivery with the same event id (so the
   * receiver can drop a copy it already handled) and a new timestamp and signature. Resolves to
   * the new delivery: status `queued`, or `held` while the endpoint is delayed. 422 when the
   * endpoint is inactive or the plugin that sends the event is off (Broadcast 3.14+).
   */
  retryDelivery<T = any>(id: Id, deliveryId: Id): Promise<T> {
    return this.httpPost<T>(`/api/v1/webhook_endpoints/${id}/deliveries/${deliveryId}/retry`);
  }
}
