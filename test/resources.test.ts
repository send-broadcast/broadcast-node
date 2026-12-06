import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { harness } from './helpers.ts';
import { Broadcast, TRIGGER_FREQUENCIES, ValidationError, meta } from '../src/index.ts';

/**
 * Wire-shape parity with broadcast-ruby, operation by operation.
 *
 * Every assertion is method + path + body, because those are what the API sees.
 * The .json suffixes on subscribers/segments/transactionals are not cosmetic —
 * they are what the Ruby gem sends, and the coverage report matches on path.
 */

describe('Discovery', () => {
  test('whoami, status, prime', async () => {
    const h = harness();
    await h.client.discovery.whoami();
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/whoami']);

    await h.client.discovery.status();
    assert.equal(h.last().path, '/api/v1/status');

    await h.client.discovery.prime();
    assert.equal(h.last().path, '/api/v1/prime');
  });

  test('skill is a raw text endpoint returning a string', async () => {
    const calls: string[] = [];
    const fetchImpl = async (input: string | URL) => {
      calls.push(input.toString());
      return new Response('# Broadcast skill', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    };
    const { Broadcast } = await import('../src/client.ts');
    const client = new Broadcast({
      apiToken: 't',
      host: 'https://mail.example.com',
      fetch: fetchImpl as unknown as typeof globalThis.fetch,
    });

    const result = await client.discovery.skill();
    assert.equal(typeof result, 'string');
    assert.match(result, /Broadcast skill/);
    assert.match(calls[0]!, /\/api\/v1\/skill$/);
  });

  test('openapi is a raw text endpoint returning the YAML document', async () => {
    const calls: string[] = [];
    const fetchImpl = async (input: string | URL) => {
      calls.push(input.toString());
      // Charset matters: rawBody decodes as text only when the server declares
      // one, so that binary raw endpoints (file assets) are not corrupted. The
      // real endpoint sends "application/yaml; charset=utf-8"; a stub without
      // the charset would return bytes and misrepresent the client as broken.
      return new Response('openapi: 3.1.0\ninfo:\n  title: Broadcast API\n', {
        status: 200,
        headers: { 'content-type': 'application/yaml; charset=utf-8' },
      });
    };
    const { Broadcast } = await import('../src/client.ts');
    const client = new Broadcast({
      apiToken: 't',
      host: 'https://mail.example.com',
      fetch: fetchImpl as unknown as typeof globalThis.fetch,
    });

    const result = await client.discovery.openapi();
    assert.equal(typeof result, 'string');
    assert.match(result, /openapi: 3\.1\.0/);
    assert.match(calls[0]!, /\/api\/v1\/openapi$/);
  });

  test('client-level convenience shims delegate to discovery', async () => {
    const h = harness();
    await h.client.whoami();
    assert.equal(h.last().path, '/api/v1/whoami');
    await h.client.status();
    assert.equal(h.last().path, '/api/v1/status');
    await h.client.prime();
    assert.equal(h.last().path, '/api/v1/prime');
  });

  test('channels lists the channels the token can reach (Broadcast 3.1)', async () => {
    const h = harness();
    await h.client.discovery.channels();
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/channels']);
    await h.client.channels();
    assert.equal(h.last().path, '/api/v1/channels');
  });

  test('channelHealth reads what is wrong in the channel (Broadcast 3.13)', async () => {
    const h = harness();
    await h.client.discovery.channelHealth();
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/channel_health']);
    await h.client.channelHealth();
    assert.equal(h.last().path, '/api/v1/channel_health');
  });
});

describe('Subscribers', () => {
  test('list hits the .json path and passes filters as query params', async () => {
    const h = harness();
    await h.client.subscribers.list({ page: 2, is_active: true, tags: ['vip', 'beta'] });

    assert.equal(h.last().method, 'GET');
    assert.equal(h.last().path, '/api/v1/subscribers.json');
    assert.equal(h.last().query.get('page'), '2');
    assert.equal(h.last().query.get('is_active'), 'true');
    assert.deepEqual(h.last().query.getAll('tags[]'), ['vip', 'beta']);
  });

  test('find', async () => {
    const h = harness();
    await h.client.subscribers.find('a@b.com');
    assert.equal(h.last().path, '/api/v1/subscribers/find.json');
    assert.equal(h.last().query.get('email'), 'a@b.com');
  });

  test('engagement names the subscriber by email or id (Broadcast 3.14)', async () => {
    const h = harness();
    await h.client.subscribers.engagement({ email: 'a@b.com' });
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/subscribers/engagement']);
    assert.equal(h.last().query.toString(), 'email=a%40b.com');

    await h.client.subscribers.engagement({ id: 7, type: 'clicked', page: 2 });
    assert.equal(h.last().query.toString(), 'id=7&type=clicked&page=2');

    assert.throws(() => h.client.subscribers.engagement({}), TypeError);
  });

  test('create wraps attributes under subscriber', async () => {
    const h = harness();
    await h.client.subscribers.create({ email: 'a@b.com', first_name: 'Ada', tags: ['vip'] });

    assert.equal(h.last().method, 'POST');
    assert.equal(h.last().path, '/api/v1/subscribers.json');
    assert.deepEqual(h.last().body, { subscriber: { email: 'a@b.com', first_name: 'Ada', tags: ['vip'] } });
  });

  test('create keeps unsubscribed_at inside subscriber', async () => {
    const h = harness();
    await h.client.subscribers.create({ email: 'gone@b.com', unsubscribed_at: '2025-03-14T09:30:00Z' });

    assert.deepEqual(h.last().body, { subscriber: { email: 'gone@b.com', unsubscribed_at: '2025-03-14T09:30:00Z' } });
  });

  test('create lifts double_opt_in and confirmation_template_id to the top level', async () => {
    const h = harness();
    await h.client.subscribers.create({
      email: 'a@b.com',
      double_opt_in: true,
      confirmation_template_id: 7,
    });

    assert.deepEqual(h.last().body, {
      subscriber: { email: 'a@b.com' },
      double_opt_in: true,
      confirmation_template_id: 7,
    });
  });

  test('create accepts an object form of double_opt_in', async () => {
    const h = harness();
    await h.client.subscribers.create({
      email: 'a@b.com',
      double_opt_in: { reply_to: 'hi@b.com', include_unsubscribe_link: false },
    });

    assert.deepEqual((h.last().body as Record<string, unknown>)['double_opt_in'], {
      reply_to: 'hi@b.com',
      include_unsubscribe_link: false,
    });
  });

  test('update sends email at the top level and the rest under subscriber', async () => {
    const h = harness();
    await h.client.subscribers.update('a@b.com', { first_name: 'Grace' });

    assert.equal(h.last().method, 'PATCH');
    assert.equal(h.last().path, '/api/v1/subscribers.json');
    assert.deepEqual(h.last().body, { email: 'a@b.com', subscriber: { first_name: 'Grace' } });
  });

  test('tag operations', async () => {
    const h = harness();
    await h.client.subscribers.addTags('a@b.com', ['vip']);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/subscribers/add_tag.json']);
    assert.deepEqual(h.last().body, { email: 'a@b.com', tags: ['vip'] });

    await h.client.subscribers.removeTags('a@b.com', ['vip']);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/subscribers/remove_tag.json']);
    assert.deepEqual(h.last().body, { email: 'a@b.com', tags: ['vip'] });
  });

  test('lifecycle actions all post the email', async () => {
    const h = harness();
    const actions = ['activate', 'deactivate', 'unsubscribe', 'resubscribe', 'redact'] as const;

    for (const action of actions) {
      await h.client.subscribers[action]('a@b.com');
      assert.equal(h.last().method, 'POST', action);
      assert.equal(h.last().path, `/api/v1/subscribers/${action}.json`);
      assert.deepEqual(h.last().body, { email: 'a@b.com' });
    }
  });
});

describe('Broadcasts', () => {
  test('CRUD wraps attributes under broadcast', async () => {
    const h = harness();
    await h.client.broadcasts.list({ page: 1 });
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/broadcasts']);

    await h.client.broadcasts.get(5);
    assert.equal(h.last().path, '/api/v1/broadcasts/5');

    await h.client.broadcasts.create({ subject: 'Hello' });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/broadcasts']);
    assert.deepEqual(h.last().body, { broadcast: { subject: 'Hello' } });

    await h.client.broadcasts.update(5, { subject: 'Edited' });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/broadcasts/5']);
    assert.deepEqual(h.last().body, { broadcast: { subject: 'Edited' } });

    // taggify_list and email_headers must land inside the wrapper, where the server reads them.
    await h.client.broadcasts.create({ subject: 'Hi', taggify_list: 'a,b', email_headers: { 'X-A': '1' } });
    assert.deepEqual(h.last().body, { broadcast: { subject: 'Hi', taggify_list: 'a,b', email_headers: { 'X-A': '1' } } });

    // An already-wrapped body is sent unchanged.
    await h.client.broadcasts.update(5, { broadcast: { subject: 'Wrapped' } });
    assert.deepEqual(h.last().body, { broadcast: { subject: 'Wrapped' } });

    await h.client.broadcasts.delete(5);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/broadcasts/5']);
  });

  test('send, schedule, cancel', async () => {
    const h = harness();
    await h.client.broadcasts.send(5);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/broadcasts/5/send_broadcast']);

    await h.client.broadcasts.schedule(5, { scheduled_send_at: '2026-08-01T09:00:00Z', scheduled_timezone: 'UTC' });
    assert.equal(h.last().path, '/api/v1/broadcasts/5/schedule_broadcast');
    assert.deepEqual(h.last().body, { scheduled_send_at: '2026-08-01T09:00:00Z', scheduled_timezone: 'UTC' });

    await h.client.broadcasts.cancelSchedule(5);
    assert.equal(h.last().path, '/api/v1/broadcasts/5/cancel_schedule');
  });

  test('statistics endpoints', async () => {
    const h = harness();
    await h.client.broadcasts.statistics(5);
    assert.equal(h.last().path, '/api/v1/broadcasts/5/statistics');

    await h.client.broadcasts.statisticsTimeline(5, { interval: 'hour' });
    assert.equal(h.last().path, '/api/v1/broadcasts/5/statistics/timeline');
    assert.equal(h.last().query.get('interval'), 'hour');

    await h.client.broadcasts.statisticsLinks(5);
    assert.equal(h.last().path, '/api/v1/broadcasts/5/statistics/links');

    await h.client.broadcasts.diagnostics(5);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/broadcasts/5/diagnostics']);
  });

  test('rendered sends subscriber_id only when given (Broadcast 3.14)', async () => {
    const h = harness();
    await h.client.broadcasts.rendered(5);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/broadcasts/5/rendered']);
    assert.equal(h.last().query.toString(), '');

    await h.client.broadcasts.rendered(5, { subscriber_id: 42 });
    assert.equal(h.last().query.toString(), 'subscriber_id=42');
  });
});

describe('Sequences', () => {
  test('CRUD wraps attributes under sequence', async () => {
    const h = harness();
    await h.client.sequences.list();
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/sequences']);

    await h.client.sequences.get(3);
    assert.equal(h.last().path, '/api/v1/sequences/3');
    assert.equal(h.last().query.has('include_steps'), false);

    await h.client.sequences.get(3, { includeSteps: true });
    assert.equal(h.last().query.get('include_steps'), 'true');

    await h.client.sequences.create({ label: 'Onboarding' });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/sequences']);
    assert.deepEqual(h.last().body, { sequence: { label: 'Onboarding' } });

    await h.client.sequences.update(3, { label: 'Renamed' });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/sequences/3']);
    assert.deepEqual(h.last().body, { sequence: { label: 'Renamed' } });

    // An already-wrapped body is sent unchanged.
    await h.client.sequences.update(3, { sequence: { label: 'Wrapped' } });
    assert.deepEqual(h.last().body, { sequence: { label: 'Wrapped' } });

    await h.client.sequences.delete(3);
    assert.equal(h.last().method, 'DELETE');
  });

  test('subscriber enrollment', async () => {
    const h = harness();
    await h.client.sequences.addSubscriber(3, { email: 'a@b.com' });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/sequences/3/add_subscriber']);
    assert.deepEqual(h.last().body, { subscriber: { email: 'a@b.com' } });

    await h.client.sequences.addSubscriber(3, { email: 'a@b.com', first_name: 'Ada', last_name: 'Lovelace' });
    assert.deepEqual(h.last().body, { subscriber: { email: 'a@b.com', first_name: 'Ada', last_name: 'Lovelace' } });

    // An already-wrapped body is not wrapped twice.
    await h.client.sequences.addSubscriber(3, { subscriber: { email: 'a@b.com', first_name: 'Ada' } });
    assert.deepEqual(h.last().body, { subscriber: { email: 'a@b.com', first_name: 'Ada' } });

    await h.client.sequences.removeSubscriber(3, 'a@b.com');
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/sequences/3/remove_subscriber']);
    assert.deepEqual(h.last().body, { subscriber: { email: 'a@b.com' } });
    assert.equal(h.last().query.toString(), '');

    await h.client.sequences.listSubscribers(3, { page: 2 });
    assert.equal(h.last().path, '/api/v1/sequences/3/list_subscribers');
    assert.equal(h.last().query.get('page'), '2');

    await h.client.sequences.diagnostics(3);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/sequences/3/diagnostics']);
  });

  test('listSubscribers sends the filters only when given (Broadcast 3.13)', async () => {
    const h = harness();
    await h.client.sequences.listSubscribers(3, { status: 'active', step_id: 5, waiting_for_room: true });
    assert.equal(h.last().path, '/api/v1/sequences/3/list_subscribers');
    assert.equal(h.last().query.toString(), 'page=1&status=active&step_id=5&waiting_for_room=true');

    await h.client.sequences.listSubscribers(3, { waiting_for_room: false });
    assert.equal(h.last().query.toString(), 'page=1&waiting_for_room=false');

    await h.client.sequences.listSubscribers(3);
    assert.equal(h.last().query.toString(), 'page=1');
  });

  test('steps wrap attributes under sequence_step', async () => {
    const h = harness();
    await h.client.sequences.listSteps(3);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/sequences/3/steps']);

    await h.client.sequences.getStep(3, 9);
    assert.equal(h.last().path, '/api/v1/sequences/3/steps/9');

    await h.client.sequences.createStep(3, { subject: 'Day 1', taggify_list: 'x' });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/sequences/3/steps']);
    assert.deepEqual(h.last().body, { sequence_step: { subject: 'Day 1', taggify_list: 'x' } });

    await h.client.sequences.updateStep(3, 9, { subject: 'Day 2' });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/sequences/3/steps/9']);
    assert.deepEqual(h.last().body, { sequence_step: { subject: 'Day 2' } });

    // An already-wrapped body is sent unchanged.
    await h.client.sequences.updateStep(3, 9, { sequence_step: { subject: 'Wrapped' } });
    assert.deepEqual(h.last().body, { sequence_step: { subject: 'Wrapped' } });

    await h.client.sequences.moveStep(3, 9, 4);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/sequences/3/steps/9/move']);
    assert.deepEqual(h.last().body, { under_id: 4 });

    await h.client.sequences.deleteStep(3, 9);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/sequences/3/steps/9']);
  });

  test('draft, publish and discardDraft (Broadcast 3.14)', async () => {
    const h = harness();
    await h.client.sequences.draft(3);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/sequences/3/draft']);

    await h.client.sequences.publish(3);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/sequences/3/publish']);

    await h.client.sequences.discardDraft(3);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/sequences/3/draft']);
  });

  test('version is sent only when given (Broadcast 3.14)', async () => {
    const h = harness();
    await h.client.sequences.listSteps(3, { version: 'live' });
    assert.equal(h.last().path, '/api/v1/sequences/3/steps');
    assert.equal(h.last().query.toString(), 'version=live');

    await h.client.sequences.listSteps(3);
    assert.equal(h.last().query.toString(), '');

    await h.client.sequences.getStep(3, 9, { version: 'draft' });
    assert.equal(h.last().path, '/api/v1/sequences/3/steps/9');
    assert.equal(h.last().query.toString(), 'version=draft');

    await h.client.sequences.get(3, { includeSteps: true, version: 'live' });
    assert.equal(h.last().query.toString(), 'include_steps=true&version=live');
  });
});

describe('Topics', () => {
  test('list and get use .json, writes wrap under topic', async () => {
    const h = harness();
    await h.client.topics.list();
    assert.equal(h.last().path, '/api/v1/topics.json');

    await h.client.topics.get(3);
    assert.equal(h.last().path, '/api/v1/topics/3.json');

    await h.client.topics.create({ name: 'Webinars', custom_data_key: 'sub_webinars' });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/topics']);
    assert.deepEqual(h.last().body, { topic: { name: 'Webinars', custom_data_key: 'sub_webinars' } });

    await h.client.topics.update(3, { unset_receives: true });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/topics/3']);
    assert.deepEqual(h.last().body, { topic: { unset_receives: true } });

    await h.client.topics.delete(3);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/topics/3']);
  });
});

describe('Subscribers custom_data_mode', () => {
  test('merge mode is sent at the top level; omitted by default', async () => {
    const h = harness();
    await h.client.subscribers.update('a@b.com', { custom_data: { sub_offers: false } }, { customDataMode: 'merge' });
    assert.deepEqual(h.last().body, {
      email: 'a@b.com',
      custom_data_mode: 'merge',
      subscriber: { custom_data: { sub_offers: false } },
    });

    await h.client.subscribers.update('a@b.com', { first_name: 'Grace' });
    assert.deepEqual(h.last().body, { email: 'a@b.com', subscriber: { first_name: 'Grace' } });
  });
});

describe('Segments', () => {
  test('list and get use .json, writes wrap under segment', async () => {
    const h = harness();
    await h.client.segments.list();
    assert.equal(h.last().path, '/api/v1/segments.json');

    await h.client.segments.get(2);
    assert.equal(h.last().path, '/api/v1/segments/2.json');

    await h.client.segments.get(2, { page: 3 });
    assert.equal(h.last().query.get('page'), '3');

    await h.client.segments.create({ name: 'VIPs' });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/segments']);
    assert.deepEqual(h.last().body, { segment: { name: 'VIPs' } });

    await h.client.segments.update(2, { name: 'Renamed' });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/segments/2']);
    assert.deepEqual(h.last().body, { segment: { name: 'Renamed' } });

    await h.client.segments.delete(2);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/segments/2']);
  });
});

describe('Templates', () => {
  test('CRUD wraps under template', async () => {
    const h = harness();
    await h.client.templates.list();
    assert.equal(h.last().path, '/api/v1/templates');

    await h.client.templates.get(4);
    assert.equal(h.last().path, '/api/v1/templates/4');

    await h.client.templates.create({ label: 'Welcome', subject: 'Hi' });
    assert.deepEqual(h.last().body, { template: { label: 'Welcome', subject: 'Hi' } });

    await h.client.templates.update(4, { template_purpose: 'confirmation' });
    assert.deepEqual(h.last().body, { template: { template_purpose: 'confirmation' } });

    await h.client.templates.delete(4);
    assert.equal(h.last().method, 'DELETE');
  });

  test('passes confirmation_page_settings through verbatim', async () => {
    const h = harness();
    const settings = { confirmed: { heading: "You're in", body: 'Thanks.' } };
    await h.client.templates.create({ label: 'C', confirmation_page_settings: settings });

    assert.deepEqual(
      ((h.last().body as Record<string, Record<string, unknown>>)['template'])!['confirmation_page_settings'],
      settings,
    );
  });
});

describe('Channel design', () => {
  test('get reads the token channel brand kit with no parameters', async () => {
    const kit = {
      colors: { accent: '#2563eb', text: '#18181b' },
      typography: { font: 'system', font_stack: 'system-ui, sans-serif' },
      layout: { width: 600, radius: 8 },
      brand: { logo_url: null, logo_width: 180, website_url: null, social_links: [], social_icon_style: 'dark' },
    };
    const h = harness(kit);

    const result = await h.client.channelDesign.get();
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/channel/design']);
    assert.equal([...h.last().query.keys()].length, 0);
    assert.equal(result.colors.accent, '#2563eb');
    assert.equal(result.layout.width, 600);
  });

  test('update sends a partial kit under channel_design and exposes warnings (2.46.0)', async () => {
    const h = harness({
      colors: { accent: '#ff5500' },
      warnings: [{ code: 'unrecognized_parameter', param: 'channel_design.layout.width', message: 'read-only' }],
    });

    const result = await h.client.channelDesign.update({ colors: { accent: '#ff5500' }, brand: { logo_url: null } });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/channel/design']);
    assert.deepEqual(h.last().body, { channel_design: { colors: { accent: '#ff5500' }, brand: { logo_url: null } } });
    assert.equal(result.colors.accent, '#ff5500');
    assert.equal(meta(result).warnings[0]!.param, 'channel_design.layout.width');
  });
});

describe('Channel settings', () => {
  test('get reads the channel settings with no parameters (2.46.0)', async () => {
    const h = harness({ general: { name: 'Northwind', language: 'de' } });

    const result = await h.client.channelSettings.get();
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/channel/settings']);
    assert.equal([...h.last().query.keys()].length, 0);
    assert.equal(result.general.language, 'de');
  });

  test('update sends partial groups under channel_settings and exposes warnings', async () => {
    const h = harness({
      general: { name: 'Northwind' },
      warnings: [{ code: 'unrecognized_parameter', param: 'channel_settings.general.domain', message: 'ignored' }],
    });

    const result = await h.client.channelSettings.update({
      unsubscribe_page: { legal_notice_url: 'https://northwind.example/impressum' },
    });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/channel/settings']);
    assert.deepEqual(h.last().body, {
      channel_settings: { unsubscribe_page: { legal_notice_url: 'https://northwind.example/impressum' } },
    });
    assert.equal(meta(result).warnings[0]!.param, 'channel_settings.general.domain');
  });
});

describe('Opt-in forms', () => {
  test('CRUD wraps under opt_in_form', async () => {
    const h = harness();
    await h.client.optInForms.list({ enabled: 'true' });
    assert.equal(h.last().path, '/api/v1/opt_in_forms');
    assert.equal(h.last().query.get('enabled'), 'true');

    await h.client.optInForms.get(6);
    assert.equal(h.last().path, '/api/v1/opt_in_forms/6');

    await h.client.optInForms.create({ label: 'Footer' });
    assert.deepEqual(h.last().body, { opt_in_form: { label: 'Footer' } });

    await h.client.optInForms.update(6, { enabled: false });
    assert.deepEqual(h.last().body, { opt_in_form: { enabled: false } });

    await h.client.optInForms.delete(6);
    assert.equal(h.last().method, 'DELETE');
  });

  test('analytics coerces Date to ISO-8601', async () => {
    const h = harness();
    await h.client.optInForms.analytics(6, { startDate: new Date('2026-01-01T00:00:00Z'), endDate: '2026-02-01' });

    assert.equal(h.last().path, '/api/v1/opt_in_forms/6/analytics');
    assert.equal(h.last().query.get('start_date'), '2026-01-01T00:00:00.000Z');
    assert.equal(h.last().query.get('end_date'), '2026-02-01');
  });

  test('analytics with no dates sends no params', async () => {
    const h = harness();
    await h.client.optInForms.analytics(6);
    assert.equal([...h.last().query.keys()].length, 0);
  });

  test('variants and duplicate', async () => {
    const h = harness();
    await h.client.optInForms.createVariant(6, { name: 'B', weight: 50 });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/opt_in_forms/6/variants']);
    assert.deepEqual(h.last().body, { name: 'B', weight: 50 });

    await h.client.optInForms.createVariant(6);
    assert.deepEqual(h.last().body, null, 'an empty variant body must not send {}');

    await h.client.optInForms.duplicate(6, { label: 'Copy' });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/opt_in_forms/6/duplicate']);
    assert.deepEqual(h.last().body, { label: 'Copy' });
  });
});

describe('Opt-in form frequency', () => {
  test('TRIGGER_FREQUENCIES lists the words the API accepts', () => {
    assert.deepEqual([...TRIGGER_FREQUENCIES], [
      'always', 'every_visit', 'once_per_session', 'once_per_day', 'once_per_week', 'once',
      'once_per_days',
    ]);
    assert.ok(Object.isFrozen(TRIGGER_FREQUENCIES));
  });

  // The server decides which words it accepts; the client sends what it is
  // given, so an older server is never refused a word it would take.
  test('trigger_settings pass through verbatim', async () => {
    const h = harness();
    await h.client.optInForms.update(6, { trigger_settings: { frequency: 'weekly' } });
    assert.deepEqual(h.last().body, { opt_in_form: { trigger_settings: { frequency: 'weekly' } } });
  });

  test('an unknown frequency comes back as ValidationError', async () => {
    const message = 'Trigger settings frequency "weekly" is not known. '
      + 'Use one of: always, every_visit, once_per_session, once_per_day, once_per_week, once';
    const fetchImpl = async () => new Response(JSON.stringify({ error: message }), {
      status: 422,
      headers: { 'content-type': 'application/json' },
    });
    const client = new Broadcast({
      apiToken: 'test-token',
      host: 'https://mail.example.com',
      retryDelay: 0,
      fetch: fetchImpl as unknown as typeof globalThis.fetch,
    });

    await assert.rejects(
      () => client.optInForms.update(6, { trigger_settings: { frequency: 'weekly' } }),
      (error: Error) => error instanceof ValidationError && error.message.includes('"weekly" is not known'),
    );
  });
});

describe('Email servers', () => {
  test('CRUD wraps under email_server', async () => {
    const h = harness();
    await h.client.emailServers.list({ limit: 10, offset: 5 });
    assert.equal(h.last().path, '/api/v1/email_servers');
    assert.equal(h.last().query.get('limit'), '10');
    assert.equal(h.last().query.get('offset'), '5');

    await h.client.emailServers.get(8);
    assert.equal(h.last().path, '/api/v1/email_servers/8');

    await h.client.emailServers.create({ name: 'SES', smtp_password: 'real-secret' });
    assert.deepEqual(h.last().body, { email_server: { name: 'SES', smtp_password: 'real-secret' } });

    await h.client.emailServers.delete(8);
    assert.equal(h.last().method, 'DELETE');
  });

  test('test connection and copy to channel', async () => {
    const h = harness();
    await h.client.emailServers.testConnection(8);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/email_servers/8/test_connection']);

    await h.client.emailServers.copyToChannel(8, 42);
    assert.equal(h.last().path, '/api/v1/email_servers/8/copy_to_channel');
    assert.deepEqual(h.last().body, { target_channel_id: 42 });

    await h.client.emailServers.usage(8);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/email_servers/8/usage']);
  });

  // The data-loss guard. The API returns credentials bullet-masked; writing one
  // back would replace a working SMTP password with bullets.
  test('update strips bullet-masked credentials and warns', async () => {
    const warnings: string[] = [];
    const h = harness({}, { logger: { warn: (m: string) => warnings.push(m) } });

    await h.client.emailServers.update(8, {
      name: 'Renamed',
      smtp_password: '••••••••',
      aws_secret_access_key: 'AKIA••••••••WXYZ',
    });

    assert.deepEqual(h.last().body, { email_server: { name: 'Renamed' } });
    assert.equal(warnings.length, 2);
    assert.match(warnings[0]!, /smtp_password/);
  });

  test('update keeps a real credential that merely contains no bullets', async () => {
    const h = harness();
    await h.client.emailServers.update(8, { smtp_password: 'genuinely-new-password' });
    assert.deepEqual(h.last().body, { email_server: { smtp_password: 'genuinely-new-password' } });
  });

  test('only the known credential fields are scrubbed', async () => {
    const h = harness();
    // A non-credential field that happens to hold bullets is left alone.
    await h.client.emailServers.update(8, { name: '••••••••' });
    assert.deepEqual(h.last().body, { email_server: { name: '••••••••' } });
  });
});

describe('Webhook endpoints', () => {
  test('CRUD wraps under webhook_endpoint', async () => {
    const h = harness();
    await h.client.webhookEndpoints.list();
    assert.equal(h.last().path, '/api/v1/webhook_endpoints');

    await h.client.webhookEndpoints.get(1);
    assert.equal(h.last().path, '/api/v1/webhook_endpoints/1');

    await h.client.webhookEndpoints.create({ url: 'https://x.com/hook', event_types: ['email.sent'] });
    assert.deepEqual(h.last().body, { webhook_endpoint: { url: 'https://x.com/hook', event_types: ['email.sent'] } });

    await h.client.webhookEndpoints.update(1, { enabled: false });
    assert.deepEqual(h.last().body, { webhook_endpoint: { enabled: false } });

    await h.client.webhookEndpoints.delete(1);
    assert.equal(h.last().method, 'DELETE');
  });

  test('test defaults to test.webhook', async () => {
    const h = harness();
    await h.client.webhookEndpoints.test(1);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/webhook_endpoints/1/test']);
    assert.deepEqual(h.last().body, { event_type: 'test.webhook' });

    await h.client.webhookEndpoints.test(1, 'email.sent');
    assert.deepEqual(h.last().body, { event_type: 'email.sent' });
  });

  test('deliveries', async () => {
    const h = harness();
    await h.client.webhookEndpoints.deliveries(1, { page: 2 });
    assert.equal(h.last().path, '/api/v1/webhook_endpoints/1/deliveries');
    assert.equal(h.last().query.get('page'), '2');
  });

  test('retryDelivery sends a delivery again (Broadcast 3.14)', async () => {
    const h = harness();
    await h.client.webhookEndpoints.retryDelivery(1, 55);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/webhook_endpoints/1/deliveries/55/retry']);
  });
});

describe('Transactionals', () => {
  test('create sends a flat payload', async () => {
    const h = harness();
    await h.client.transactionals.create({
      to: 'a@b.com',
      subject: 'Receipt',
      body: '<p>Thanks</p>',
      replyTo: 'support@b.com',
    });

    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/transactionals.json']);
    assert.deepEqual(h.last().body, {
      to: 'a@b.com',
      subject: 'Receipt',
      body: '<p>Thanks</p>',
      reply_to: 'support@b.com',
    });
  });

  test('omits keys that were not provided', async () => {
    const h = harness();
    await h.client.transactionals.create({ to: 'a@b.com', subject: 'Hi', body: 'x' });
    assert.deepEqual(Object.keys(h.last().body as object).sort(), ['body', 'subject', 'to']);
  });

  test('sends the Idempotency-Key header', async () => {
    const h = harness();
    await h.client.transactionals.create({ to: 'a@b.com', subject: 'S', body: 'B', idempotencyKey: 'order-42' });

    assert.equal(h.last().headers['idempotency-key'], 'order-42');
    assert.equal((h.last().body as Record<string, unknown>)['idempotencyKey'], undefined, 'the key is a header, not a body field');
    assert.equal((h.last().body as Record<string, unknown>)['idempotency_key'], undefined);
  });

  test('a blank idempotency key sends no header', async () => {
    const h = harness();
    await h.client.transactionals.create({ to: 'a@b.com', subject: 'S', body: 'B', idempotencyKey: '   ' });
    assert.equal(h.last().headers['idempotency-key'], undefined);
  });

  test('rejects an over-long idempotency key before sending', async () => {
    const h = harness();
    await assert.rejects(
      () => h.client.transactionals.create({ to: 'a@b.com', subject: 'S', body: 'B', idempotencyKey: 'x'.repeat(256) }),
      (e: Error) => {
        assert.match(e.message, /255 characters or fewer/);
        return true;
      },
    );
    assert.equal(h.calls.length, 0, 'must not have issued the request');
  });

  test('accepts a key of exactly 255 characters', async () => {
    const h = harness();
    await h.client.transactionals.create({ to: 'a@b.com', subject: 'S', body: 'B', idempotencyKey: 'x'.repeat(255) });
    assert.equal(h.last().headers['idempotency-key']!.length, 255);
  });

  test('passes template and double opt-in options through', async () => {
    const h = harness();
    await h.client.transactionals.create({
      to: 'a@b.com',
      templateId: 3,
      doubleOptIn: true,
      confirmationTemplateId: 9,
      includeUnsubscribeLink: true,
      preheader: 'Peek',
      subscriber: { first_name: 'Ada' },
    });

    assert.deepEqual(h.last().body, {
      to: 'a@b.com',
      template_id: 3,
      double_opt_in: true,
      confirmation_template_id: 9,
      include_unsubscribe_link: true,
      preheader: 'Peek',
      subscriber: { first_name: 'Ada' },
    });
  });

  test('get', async () => {
    const h = harness();
    await h.client.transactionals.get(11);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/transactionals/11.json']);
  });

  test('client.sendEmail is a shim over transactionals.create', async () => {
    const h = harness();
    await h.client.sendEmail({ to: 'a@b.com', subject: 'S', body: 'B' });
    assert.equal(h.last().path, '/api/v1/transactionals.json');
  });
});

describe('Autopilots', () => {
  test('CRUD wraps under autopilot', async () => {
    const h = harness();
    await h.client.autopilots.list();
    assert.equal(h.last().path, '/api/v1/autopilots');

    await h.client.autopilots.get(2);
    assert.equal(h.last().path, '/api/v1/autopilots/2');

    await h.client.autopilots.create({ name: 'Weekly', ai_model: 'openai/gpt-4o' });
    assert.deepEqual(h.last().body, { autopilot: { name: 'Weekly', ai_model: 'openai/gpt-4o' } });

    await h.client.autopilots.update(2, { copies_to_generate: 5 });
    assert.deepEqual(h.last().body, { autopilot: { copies_to_generate: 5 } });

    await h.client.autopilots.delete(2);
    assert.equal(h.last().method, 'DELETE');
  });

  test('lifecycle and runs', async () => {
    const h = harness();
    for (const action of ['activate', 'pause', 'deactivate'] as const) {
      await h.client.autopilots[action](2);
      assert.deepEqual([h.last().method, h.last().path], ['POST', `/api/v1/autopilots/2/${action}`]);
    }

    await h.client.autopilots.triggerRun(2);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/autopilots/2/trigger_run']);

    await h.client.autopilots.runs(2, { limit: 10 });
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/autopilots/2/runs']);
    assert.equal(h.last().query.get('limit'), '10');
  });

  test('update strips a bullet-masked openrouter key and warns', async () => {
    const warnings: string[] = [];
    const h = harness({}, { logger: { warn: (m: string) => warnings.push(m) } });

    await h.client.autopilots.update(2, { openrouter_api_key: '••••••••', ai_model: 'openai/gpt-4o' });

    assert.deepEqual(h.last().body, { autopilot: { ai_model: 'openai/gpt-4o' } });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /openrouter_api_key/);
  });

  test('a real openrouter key is sent through', async () => {
    const h = harness();
    await h.client.autopilots.update(2, { openrouter_api_key: 'sk-or-v1-realkey' });
    assert.deepEqual(h.last().body, { autopilot: { openrouter_api_key: 'sk-or-v1-realkey' } });
  });
});

describe('Channel scoping', () => {
  test('broadcastChannelId is injected into query params', async () => {
    const h = harness({}, { broadcastChannelId: 42 });
    await h.client.broadcasts.list();
    assert.equal(h.last().query.get('broadcast_channel_id'), '42');
  });

  test('broadcastChannelId is injected into bodies', async () => {
    const h = harness({}, { broadcastChannelId: 42 });
    await h.client.broadcasts.create({ subject: 'Hi' });
    assert.deepEqual(h.last().body, { broadcast: { subject: 'Hi' }, broadcast_channel_id: 42 });
  });

  test('an explicit broadcast_channel_id wins', async () => {
    const h = harness({}, { broadcastChannelId: 42 });
    await h.client.broadcasts.list({ broadcast_channel_id: 7 });
    assert.equal(h.last().query.get('broadcast_channel_id'), '7');
  });

  test('withChannel scopes only the calls inside it', async () => {
    const h = harness();

    await h.client.withChannel(99, async () => {
      await h.client.broadcasts.list();
    });
    assert.equal(h.last().query.get('broadcast_channel_id'), '99');

    await h.client.broadcasts.list();
    assert.equal(h.last().query.has('broadcast_channel_id'), false, 'the override must not leak past the block');
  });

  test('withChannel restores the previous scope even when the block throws', async () => {
    const h = harness({}, { broadcastChannelId: 42 });

    await assert.rejects(() =>
      h.client.withChannel(99, async () => {
        throw new Error('boom');
      }),
    );

    await h.client.broadcasts.list();
    assert.equal(h.last().query.get('broadcast_channel_id'), '42');
  });

  test('withChannel returns the block result', async () => {
    const h = harness({ id: 1 });
    const result = await h.client.withChannel(99, async () => 'returned');
    assert.equal(result, 'returned');
  });
});

describe('Suppressions', () => {
  test('list, add, remove, bulk, check match the ruby gem wire shapes', async () => {
    const h = harness();

    await h.client.suppressions.list({ page: 2, email: 'example.com' });
    assert.equal(h.last().path, '/api/v1/suppressions.json');
    assert.equal(h.last().query.get('page'), '2');
    assert.equal(h.last().query.get('email'), 'example.com');

    await h.client.suppressions.add('blocked@example.com');
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/suppressions.json']);
    assert.deepEqual(h.last().body, { email: 'blocked@example.com' });

    await h.client.suppressions.remove('blocked@example.com');
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/suppressions.json']);
    assert.deepEqual(h.last().body, { email: 'blocked@example.com' });

    await h.client.suppressions.bulkAdd(['a@example.com', 'b@example.com']);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/suppressions/bulk.json']);
    assert.deepEqual(h.last().body, { emails: ['a@example.com', 'b@example.com'] });

    await h.client.suppressions.bulkRemove(['a@example.com']);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/suppressions/bulk.json']);
    assert.deepEqual(h.last().body, { emails: ['a@example.com'] });

    await h.client.suppressions.check('blocked@example.com');
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/suppressions/check.json']);
    assert.equal(h.last().query.get('email'), 'blocked@example.com');
  });

  test('check returns the parsed body', async () => {
    const h = harness({ email: 'blocked@example.com', suppressed: true, scope: 'global' });
    const result = await h.client.suppressions.check('blocked@example.com');
    assert.equal(result.suppressed, true);
    assert.equal(result.scope, 'global');
  });
});

describe('Global suppressions', () => {
  test('list, add, remove, bulk hit the global resource', async () => {
    const h = harness();

    await h.client.globalSuppressions.list();
    assert.equal(h.last().path, '/api/v1/global_suppressions.json');

    await h.client.globalSuppressions.add('blocked@example.com');
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/global_suppressions.json']);
    assert.deepEqual(h.last().body, { email: 'blocked@example.com' });

    await h.client.globalSuppressions.remove('blocked@example.com');
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/global_suppressions.json']);

    await h.client.globalSuppressions.bulkAdd(['a@example.com']);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/global_suppressions/bulk.json']);

    await h.client.globalSuppressions.bulkRemove(['a@example.com']);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/global_suppressions/bulk.json']);
    assert.deepEqual(h.last().body, { emails: ['a@example.com'] });
  });

  test('there is no check on the global resource', () => {
    const h = harness();
    assert.equal((h.client.globalSuppressions as any).check, undefined);
  });
});

describe('Users', () => {
  test('client.users exists', () => {
    const h = harness();
    assert.ok(h.client.users);
  });

  test('list passes compacted query params', async () => {
    const h = harness();
    await h.client.users.list({ limit: 10, offset: 5, q: 'ada', status: 'active' });
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/users']);
    assert.equal(h.last().query.get('limit'), '10');
    assert.equal(h.last().query.get('offset'), '5');
    assert.equal(h.last().query.get('q'), 'ada');
    assert.equal(h.last().query.get('status'), 'active');
  });

  test('list with no params sends no query', async () => {
    const h = harness();
    await h.client.users.list();
    assert.equal([...h.last().query.keys()].length, 0);
  });

  test('get reads a single user', async () => {
    const h = harness();
    await h.client.users.get(7);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/users/7']);
  });

  test('create wraps under user', async () => {
    const h = harness();
    await h.client.users.create({
      email: 'ada@example.com',
      first_name: 'Ada',
      last_name: 'Lovelace',
      send_password_reset: true,
    });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/users']);
    assert.deepEqual(h.last().body, {
      user: { email: 'ada@example.com', first_name: 'Ada', last_name: 'Lovelace', send_password_reset: true },
    });
  });

  test('update wraps under user', async () => {
    const h = harness();
    await h.client.users.update(7, { first_name: 'Grace' });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/users/7']);
    assert.deepEqual(h.last().body, { user: { first_name: 'Grace' } });
  });

  test('deactivate, activate, delete', async () => {
    const h = harness();

    await h.client.users.deactivate(7);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/users/7/deactivate']);

    await h.client.users.activate(7);
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/users/7/activate']);

    await h.client.users.delete(7);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/users/7']);
  });

  test('channelPermissions lists a user\'s channel permissions', async () => {
    const h = harness();
    await h.client.users.channelPermissions(7);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/users/7/channel_permissions']);
  });

  test('setChannelPermissions PUTs with permissions', async () => {
    const h = harness();
    await h.client.users.setChannelPermissions(7, 3, { permissions: { subscribers_read: true } });
    assert.deepEqual([h.last().method, h.last().path], ['PUT', '/api/v1/users/7/channel_permissions/3']);
    assert.deepEqual(h.last().body, { permissions: { subscribers_read: true } });
  });

  test('setChannelPermissions PUTs with role', async () => {
    const h = harness();
    await h.client.users.setChannelPermissions(7, 3, { role: 'Editor' });
    assert.deepEqual(h.last().body, { role: 'Editor' });
  });

  test('setChannelPermissions PUTs with presetId as preset_id', async () => {
    const h = harness();
    await h.client.users.setChannelPermissions(7, 3, { presetId: 12 });
    assert.deepEqual(h.last().body, { preset_id: 12 });
  });

  test('setChannelPermissions requires exactly one of permissions|role|presetId', async () => {
    const h = harness();

    await assert.rejects(() => h.client.users.setChannelPermissions(7, 3, {} as any), /exactly one/);
    await assert.rejects(
      () => h.client.users.setChannelPermissions(7, 3, { role: 'Editor', presetId: 12 } as any),
      /exactly one/,
    );
  });

  test('removeChannelPermissions DELETEs', async () => {
    const h = harness();
    await h.client.users.removeChannelPermissions(7, 3);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/users/7/channel_permissions/3']);
  });

  test('bulkChannelPermissions POSTs with snake_case wire keys', async () => {
    const h = harness();
    await h.client.users.bulkChannelPermissions(7, {
      broadcastChannelIds: [1, 2],
      role: 'Viewer',
    });
    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/users/7/channel_permissions/bulk']);
    assert.deepEqual(h.last().body, { broadcast_channel_ids: [1, 2], role: 'Viewer' });
  });

  test('bulkChannelPermissions requires exactly one of permissions|role|presetId', async () => {
    const h = harness();
    await assert.rejects(
      () => h.client.users.bulkChannelPermissions(7, { broadcastChannelIds: [1] } as any),
      /exactly one/,
    );
  });

  test('systemPermissions reads', async () => {
    const h = harness();
    await h.client.users.systemPermissions(7);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/users/7/system_permissions']);
  });

  test('updateSystemPermissions PATCHes with a permissions body', async () => {
    const h = harness();
    await h.client.users.updateSystemPermissions(7, { user_management: true });
    assert.deepEqual([h.last().method, h.last().path], ['PATCH', '/api/v1/users/7/system_permissions']);
    assert.deepEqual(h.last().body, { permissions: { user_management: true } });
  });
});

describe('File assets', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const asset = {
    id: 12,
    filename: 'logo.png',
    content_type: 'image/png',
    byte_size: 8,
    url: 'https://mail.example.com/files/abc-logo.png',
    created_at: '2026-10-14T09:00:00Z',
  };

  function form(body: unknown): FormData {
    assert.ok(body instanceof FormData, 'the upload must be sent as multipart/form-data');
    return body;
  }

  test('list passes filter, limit and offset as query params', async () => {
    const h = harness({ data: [asset], total: 1 });
    const result = await h.client.fileAssets.list({ filter: 'logo', limit: 10, offset: 20 });

    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/file_assets']);
    assert.equal(h.last().query.get('filter'), 'logo');
    assert.equal(h.last().query.get('limit'), '10');
    assert.equal(h.last().query.get('offset'), '20');
    assert.equal(result.total, 1);
    assert.equal(result.data[0].url, asset.url);
  });

  test('get', async () => {
    const h = harness(asset);
    const result = await h.client.fileAssets.get(12);
    assert.deepEqual([h.last().method, h.last().path], ['GET', '/api/v1/file_assets/12']);
    assert.equal(result.filename, 'logo.png');
  });

  test('upload sends bytes as a multipart "file" part, typed from the extension', async () => {
    const h = harness(asset);
    const result = await h.client.fileAssets.upload(png, { filename: 'logo.png' });

    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/file_assets']);
    // fetch must set multipart/form-data with its own boundary; a JSON
    // content type here would make the server ignore the body.
    assert.equal(h.last().headers['content-type'], undefined);

    const file = form(h.last().body).get('file');
    assert.ok(file instanceof File);
    assert.equal(file.name, 'logo.png');
    assert.equal(file.type, 'image/png');
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png);
    assert.equal(form(h.last().body).has('channel_restricted'), false);
    assert.equal(result.id, 12);
  });

  test('upload accepts a Blob, channelRestricted, contentType and an idempotency key', async () => {
    const h = harness(asset);
    await h.client.fileAssets.upload(new Blob([png]), {
      filename: 'photo.bin',
      contentType: 'image/jpeg',
      channelRestricted: true,
      idempotencyKey: 'upload-1',
    });

    const body = form(h.last().body);
    const file = body.get('file') as File;
    assert.equal(file.name, 'photo.bin');
    assert.equal(file.type, 'image/jpeg');
    assert.equal(body.get('channel_restricted'), 'true');
    assert.equal(h.last().headers['idempotency-key'], 'upload-1');
  });

  test('upload reads a file path, taking the name and type from it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'broadcast-file-assets-'));
    const path = join(dir, 'Banner.JPG');
    await writeFile(path, png);

    const h = harness(asset);
    await h.client.fileAssets.upload(path);

    const file = form(h.last().body).get('file') as File;
    assert.equal(file.name, 'Banner.JPG');
    assert.equal(file.type, 'image/jpeg');
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png);
  });

  test('upload of bytes without a filename rejects before any request', async () => {
    const h = harness(asset);
    await assert.rejects(() => h.client.fileAssets.upload(png), TypeError);
    assert.equal(h.calls.length, 0);
  });

  test('broadcastChannelId is added to the multipart body', async () => {
    const h = harness(asset, { broadcastChannelId: 42 });
    await h.client.fileAssets.upload(png, { filename: 'logo.png' });

    const body = form(h.last().body);
    assert.equal(body.get('broadcast_channel_id'), '42');
    assert.ok(body.get('file') instanceof File);
  });

  test('uploadBase64 sends a flat JSON body', async () => {
    const h = harness(asset);
    const data = Buffer.from(png).toString('base64');
    await h.client.fileAssets.uploadBase64({
      filename: 'logo.png',
      data,
      contentType: 'image/png',
      channelRestricted: false,
      idempotencyKey: 'b64-1',
    });

    assert.deepEqual([h.last().method, h.last().path], ['POST', '/api/v1/file_assets']);
    assert.equal(h.last().headers['content-type'], 'application/json');
    assert.deepEqual(h.last().body, { filename: 'logo.png', data, content_type: 'image/png', channel_restricted: false });
    assert.equal(h.last().headers['idempotency-key'], 'b64-1');
  });

  test('delete', async () => {
    const h = harness({ message: 'File asset deleted successfully' });
    const result = await h.client.fileAssets.delete(12);
    assert.deepEqual([h.last().method, h.last().path], ['DELETE', '/api/v1/file_assets/12']);
    assert.equal(result.message, 'File asset deleted successfully');
  });

  test('deleting the Brand Kit logo comes back as ValidationError', async () => {
    const message = "This file is the channel's Brand Kit logo. Choose another logo (or none) in Settings > Brand Kit "
      + 'or with PATCH /api/v1/channel/design, then delete the file.';
    const fetchImpl = async () => new Response(JSON.stringify({ error: message }), {
      status: 422,
      headers: { 'content-type': 'application/json' },
    });
    const client = new Broadcast({
      apiToken: 'test-token',
      host: 'https://mail.example.com',
      retryDelay: 0,
      fetch: fetchImpl as unknown as typeof globalThis.fetch,
    });

    await assert.rejects(
      () => client.fileAssets.delete(12),
      (error: Error) => error instanceof ValidationError && error.message.includes('Brand Kit logo'),
    );
  });
});
