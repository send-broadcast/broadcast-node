import { BaseResource, compact, type Id, type Params } from './base.ts';

export interface SubscriberListParams extends Params {
  page?: number;
  is_active?: boolean;
  source?: string;
  /** Exact match on the campaign the subscriber signed up with (Broadcast 3.15+). */
  signup_campaign?: string;
  /** ISO-8601. An unparseable value is *ignored* by the server and returns a warning. */
  created_after?: string;
  created_before?: string;
  /** AND logic — the subscriber must carry all of them. */
  tags?: string[];
  /** Partial, case-insensitive match. Not exact. */
  email?: string;
  confirmation_status?: 'confirmed' | 'unconfirmed';
  /** JSONB containment, e.g. { plan: 'pro' }. */
  custom_data?: Record<string, unknown>;
}

export type SubscriberEngagementType =
  | 'sent'
  | 'delivered'
  | 'opened'
  | 'machine_opened'
  | 'clicked'
  | 'bot_clicked'
  | 'bounced'
  | 'complained'
  | 'unsubscribed';

/** Name the subscriber by `email` or `id`. */
export interface SubscriberEngagementParams extends Params {
  email?: string;
  id?: Id;
  type?: SubscriberEngagementType;
  page?: number;
}

export interface SubscriberUpdateOptions {
  customDataMode?: 'replace' | 'merge';
}

export interface DoubleOptInOptions {
  reply_to?: string;
  confirmation_template_id?: Id;
  include_unsubscribe_link?: boolean;
}

export interface SubscriberCreateParams extends Params {
  email: string;
  first_name?: string;
  last_name?: string;
  is_active?: boolean;
  source?: string;
  /** The utm_campaign the person signed up with, max 100 characters (Broadcast 3.15+). */
  signup_campaign?: string;
  subscribed_at?: string;
  ip_address?: string;
  tags?: string[];
  custom_data?: Record<string, unknown>;
  /**
   * Any token, create only — ISO 8601. Stores the subscriber as unsubscribed in
   * the same request (inactive, on the unsubscribe list), for migrating a list
   * with its opt-outs intact. No confirmation email; 422 if it is in the future
   * or sent with is_active: true.
   */
  unsubscribed_at?: string;

  // Top-level options, NOT wrapped under `subscriber:`.
  double_opt_in?: boolean | DoubleOptInOptions;
  confirmation_template_id?: Id;

  /**
   * Admin tokens only — backdate the confirmation timestamp on create, for
   * migrating an already-confirmed list off another provider. Ignored with a
   * warning on update, and ignored entirely for channel-scoped tokens.
   */
  confirmed_at?: string;
}

export class Subscribers extends BaseResource {
  list<T = any>(params: SubscriberListParams = {}): Promise<T> {
    return this.httpGet<T>('/api/v1/subscribers.json', params);
  }

  find<T = any>(email: string): Promise<T> {
    return this.httpGet<T>('/api/v1/subscribers/find.json', { email });
  }

  /**
   * A subscriber's sends, opens, clicks, bounces, complaints and unsubscribes in this channel,
   * newest first, 250 per page (with `pagination`). Name the subscriber by `email` or `id`
   * (Broadcast 3.14+).
   */
  engagement<T = any>(params: SubscriberEngagementParams): Promise<T> {
    if (params.email === undefined && params.id === undefined) {
      throw new TypeError('engagement needs email or id');
    }

    const query = compact({ email: params.email, id: params.id, type: params.type, page: params.page });
    return this.httpGet<T>('/api/v1/subscribers/engagement', query);
  }

  /**
   * Create or upsert a subscriber. Attributes are wrapped under `subscriber:`,
   * except double_opt_in and confirmation_template_id, which the API expects at
   * the top level.
   *
   * `unsubscribed_at` creates an already-unsubscribed subscriber; to
   * unsubscribe an existing one, use unsubscribe(email).
   */
  create<T = any>(params: SubscriberCreateParams): Promise<T> {
    const { double_opt_in, confirmation_template_id, ...attrs } = params;

    const payload: Params = { subscriber: attrs };
    if (double_opt_in !== undefined) payload['double_opt_in'] = double_opt_in;
    if (confirmation_template_id !== undefined) payload['confirmation_template_id'] = confirmation_template_id;

    return this.httpPost<T>('/api/v1/subscribers.json', payload);
  }

  /**
   * customDataMode: 'replace' (the API default) stores custom_data as sent;
   * 'merge' changes only the keys sent, and a null value deletes that key.
   */
  update<T = any>(email: string, attrs: Params, options: SubscriberUpdateOptions = {}): Promise<T> {
    const payload: Params = { email, subscriber: attrs };
    if (options.customDataMode) payload['custom_data_mode'] = options.customDataMode;
    return this.httpPatch<T>('/api/v1/subscribers.json', payload);
  }

  addTags<T = any>(email: string, tags: string[]): Promise<T> {
    return this.httpPost<T>('/api/v1/subscribers/add_tag.json', { email, tags });
  }

  removeTags<T = any>(email: string, tags: string[]): Promise<T> {
    return this.httpDelete<T>('/api/v1/subscribers/remove_tag.json', { email, tags });
  }

  activate<T = any>(email: string): Promise<T> {
    return this.httpPost<T>('/api/v1/subscribers/activate.json', { email });
  }

  deactivate<T = any>(email: string): Promise<T> {
    return this.httpPost<T>('/api/v1/subscribers/deactivate.json', { email });
  }

  unsubscribe<T = any>(email: string): Promise<T> {
    return this.httpPost<T>('/api/v1/subscribers/unsubscribe.json', { email });
  }

  resubscribe<T = any>(email: string): Promise<T> {
    return this.httpPost<T>('/api/v1/subscribers/resubscribe.json', { email });
  }

  /** Irreversible: scrubs personal data while keeping aggregate counts intact. */
  redact<T = any>(email: string): Promise<T> {
    return this.httpPost<T>('/api/v1/subscribers/redact.json', { email });
  }
}

export { compact };
