import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NOTIFICATION_TYPES, buildMaterializeRender } from '../../backend/src/notifications/domain/eventTypes';
import { isAllowedDeepLink } from '../../backend/src/notifications/domain/deepLinks';
import { NOTIFICATIONS_HREF, isAllowedNotificationLink, notificationDestination, resolveNotificationHref } from './linking';

const ID = '3f2b8a5e-1c4d-4e6f-9a0b-1c2d3e4f5a6b';

describe('notification deep links on tap', () => {
  it('opens an opaque Find identity and rejects query strings and private media paths',()=>{
    assert.equal(resolveNotificationHref(`/find/${ID}`),`/find/${ID}`);
    for(const link of [`/find/${ID}?token=secret`,`/find/${ID}/media/original`,'/find/not-an-id'])assert.equal(resolveNotificationHref(link),NOTIFICATIONS_HREF);
  });
  it('falls back to the inbox for anything not allowlisted', () => {
    assert.equal(resolveNotificationHref(null), NOTIFICATIONS_HREF);
    assert.equal(resolveNotificationHref('https://evil.example/collection'), NOTIFICATIONS_HREF);
    assert.equal(resolveNotificationHref('/collection/not-a-uuid'), NOTIFICATIONS_HREF);
    assert.equal(resolveNotificationHref(`/collection/${ID}?utm=x`), NOTIFICATIONS_HREF);
    assert.equal(resolveNotificationHref('//evil.example'), NOTIFICATIONS_HREF);
    assert.equal(resolveNotificationHref(`/collection/${ID}`), `/collection/${ID}`);
    assert.equal(resolveNotificationHref(`/(tabs)/create/review?ingestId=${ID}`), `/(tabs)/create/review?ingestId=${ID}`);
  });

  it('accepts every link the server can render, and nothing the server would reject', () => {
    const payload = {
      campaignId:ID,title:'Test notice',body:'Fixture content',deepLink:'/notifications',
      findId:ID,outcome:'found',
      collectionId: ID,
      ingestId: ID,
      connectedAccountId: ID,
      provider: 'youtube',
      status: 'ACTIVE',
      productCount: 2,
    };
    for (const type of Object.keys(NOTIFICATION_TYPES)) {
      const { deep_link } = buildMaterializeRender({ eventType: type, recipientUserId: ID, payload });
      assert.ok(isAllowedNotificationLink(deep_link), `${type} → ${deep_link}`);
    }
    for (const link of ['/creator/ana.b', '/creator/AB', '/settings', '/analytics', '/notifications', '/cart', '/']) {
      assert.equal(isAllowedNotificationLink(link), isAllowedDeepLink(link), link);
    }
  });
});

it('opens every allowed destination inside the inbox stack', () => {
  for (const link of [`/find/${ID}`, `/collection/${ID}`, '/creator/ana.b', '/settings', '/analytics']) {
    assert.equal(notificationDestination(link), '/notifications' + link);
  }
  assert.equal(notificationDestination(`/(tabs)/create/review?ingestId=${ID}`), `/notifications/review?ingestId=${ID}`);
  assert.equal(notificationDestination('/settings/privacy'), NOTIFICATIONS_HREF);
  assert.equal(notificationDestination('/notifications'), NOTIFICATIONS_HREF);
});
