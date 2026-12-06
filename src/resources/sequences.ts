import { BaseResource, wrapIn, type Id, type Params } from './base.ts';

/**
 * Which steps a read returns (Broadcast 3.14+): `live` is the published steps subscribers follow, `draft` the
 * unpublished draft. Without it the server returns the draft when one exists, else the published steps.
 */
export type SequenceStepVersion = 'live' | 'draft';

function versionQuery(version: SequenceStepVersion | undefined): Params {
  return version === undefined ? {} : { version };
}

export class Sequences extends BaseResource {
  list<T = any>(params: Params = {}): Promise<T> {
    return this.httpGet<T>('/api/v1/sequences', params);
  }

  /** `includeSteps` adds the step summaries; `version` (Broadcast 3.14+) picks which steps. */
  get<T = any>(id: Id, options: { includeSteps?: boolean; version?: SequenceStepVersion } = {}): Promise<T> {
    const query: Params = options.includeSteps ? { include_steps: true } : {};
    return this.httpGet<T>(`/api/v1/sequences/${id}`, { ...query, ...versionQuery(options.version) });
  }

  /** Nests the attributes under `sequence`, because the API reads them with `params.require(:sequence)`. */
  create<T = any>(attrs: Params): Promise<T> {
    return this.httpPost<T>('/api/v1/sequences', wrapIn('sequence', attrs));
  }

  /** Nests the attributes under `sequence`, like `create`. */
  update<T = any>(id: Id, attrs: Params): Promise<T> {
    return this.httpPatch<T>(`/api/v1/sequences/${id}`, wrapIn('sequence', attrs));
  }

  delete<T = any>(id: Id): Promise<T> {
    return this.httpDelete<T>(`/api/v1/sequences/${id}`);
  }

  // --- Subscriber enrollment ---

  //
  // Both nest the attributes under `subscriber`, because the API reads them
  // with `params.require(:subscriber)`. Sent flat, the server answers 400.

  /**
   * Enrolls a subscriber. Pass `{ email, first_name?, last_name? }`; the client
   * wraps it in `subscriber`. A body that already has `subscriber` is sent as is.
   */
  addSubscriber<T = any>(sequenceId: Id, attrs: Params): Promise<T> {
    return this.httpPost<T>(`/api/v1/sequences/${sequenceId}/add_subscriber`, wrapIn('subscriber', attrs));
  }

  removeSubscriber<T = any>(sequenceId: Id, email: string): Promise<T> {
    return this.httpDelete<T>(`/api/v1/sequences/${sequenceId}/remove_subscriber`, { subscriber: { email } });
  }

  /**
   * Subscribers enrolled in the sequence. The filters (Broadcast 3.13+) are sent
   * only when given: `status` (active, completed, paused, busy, error, removed),
   * `step_id`, and `waiting_for_room` (sent as `true`/`false`).
   */
  listSubscribers<T = any>(
    sequenceId: Id,
    params: {
      page?: number;
      status?: 'active' | 'completed' | 'paused' | 'busy' | 'error' | 'removed';
      step_id?: Id;
      waiting_for_room?: boolean;
    } = {},
  ): Promise<T> {
    const query: Params = { page: params.page ?? 1 };
    if (params.status !== undefined) query.status = params.status;
    if (params.step_id !== undefined) query.step_id = params.step_id;
    if (params.waiting_for_room !== undefined) query.waiting_for_room = params.waiting_for_room ? 'true' : 'false';
    return this.httpGet<T>(`/api/v1/sequences/${sequenceId}/list_subscribers`, query);
  }

  /** Why subscribers do or do not get the sequence email, in one read (Broadcast 3.13+). */
  diagnostics<T = any>(sequenceId: Id): Promise<T> {
    return this.httpGet<T>(`/api/v1/sequences/${sequenceId}/diagnostics`);
  }

  // --- Draft and live versions (Broadcast 3.14+) ---
  //
  // While subscribers are on a sequence's steps (`live` in the sequence JSON),
  // step creates, updates, deletes and moves go to an unpublished draft (the
  // response has the warning `saved_to_draft`), and subscribers keep following
  // the published steps until `publish`.

  /**
   * The draft: what publishing it changes (added, changed, removed and moved public step ids), the removed steps
   * with subscribers and the step they move to, and the errors that stop a publish (`publishable`). Read-only;
   * `has_draft` is false when there is no draft.
   */
  draft<T = any>(sequenceId: Id): Promise<T> {
    return this.httpGet<T>(`/api/v1/sequences/${sequenceId}/draft`);
  }

  /**
   * Makes the draft the live version. Step ids stay the same; subscribers on a removed step move to the next step
   * that survives. Cannot be undone: read `draft` first. Throws ValidationError (422) when there is no draft or it
   * is not valid (`errors[].code`: no_draft, entry_point_count, missing_parent, missing_branches, invalid_step);
   * nothing is changed then.
   */
  publish<T = any>(sequenceId: Id): Promise<T> {
    return this.httpPost<T>(`/api/v1/sequences/${sequenceId}/publish`);
  }

  /** Deletes the draft; the published steps stay. Throws ValidationError (422, code no_draft) with no draft. */
  discardDraft<T = any>(sequenceId: Id): Promise<T> {
    return this.httpDelete<T>(`/api/v1/sequences/${sequenceId}/draft`);
  }

  // --- Steps ---
  //
  // Steps hang off the sequences resource rather than living at
  // client.sequenceSteps, matching the nested routes.

  /** `version` (Broadcast 3.14+): `live` or `draft`. Step ids are public ids in both versions. */
  listSteps<T = any>(sequenceId: Id, options: { version?: SequenceStepVersion } = {}): Promise<T> {
    return this.httpGet<T>(`/api/v1/sequences/${sequenceId}/steps`, versionQuery(options.version));
  }

  getStep<T = any>(sequenceId: Id, stepId: Id, options: { version?: SequenceStepVersion } = {}): Promise<T> {
    return this.httpGet<T>(`/api/v1/sequences/${sequenceId}/steps/${stepId}`, versionQuery(options.version));
  }

  /**
   * Nests the attributes under `sequence_step`, because the API reads them with `params.require(:sequence_step)`.
   * Older servers drop `taggify_list` when it is sent flat.
   */
  createStep<T = any>(sequenceId: Id, attrs: Params): Promise<T> {
    return this.httpPost<T>(`/api/v1/sequences/${sequenceId}/steps`, wrapIn('sequence_step', attrs));
  }

  /** Nests the attributes under `sequence_step`, like `createStep`. */
  updateStep<T = any>(sequenceId: Id, stepId: Id, attrs: Params): Promise<T> {
    return this.httpPatch<T>(`/api/v1/sequences/${sequenceId}/steps/${stepId}`, wrapIn('sequence_step', attrs));
  }

  /** Reorders a step to sit directly after `underId`. */
  moveStep<T = any>(sequenceId: Id, stepId: Id, underId: Id): Promise<T> {
    return this.httpPost<T>(`/api/v1/sequences/${sequenceId}/steps/${stepId}/move`, { under_id: underId });
  }

  deleteStep<T = any>(sequenceId: Id, stepId: Id): Promise<T> {
    return this.httpDelete<T>(`/api/v1/sequences/${sequenceId}/steps/${stepId}`);
  }
}
