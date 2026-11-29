// Campaign kits: a hub's timed campaign, added to a branch's Social queue with its own details.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kitPostsOf, fillLocal, missingLocal, kitWhen, addKit, kitState, kitAdoption, kitFromPosts } from '../src/platform/campaignKit.js';
import { blankSocial } from '../src/platform/social.js';

const item = (version = 1, posts = [{ id: 'p1', day: 0, time: '09:00', text: 'Hello from the {office} in {town}' }, { id: 'p2', day: 2, time: '12:30', text: 'Write to {contact}' }]) =>
  ({ id: 'campaign', kind: 'campaign', title: 'Plan Ahead Week', version, payload: { window: ['2027-05-04', '2027-05-08'], posts } });
let n = 0;
const uid = () => `post_${++n}`;

test('kit posts read in one shape; local details fill in, and gaps are named', () => {
  assert.deepEqual(kitPostsOf({ posts: ['a', 'b'] }).map((p) => [p.id, p.day, p.time]), [['p1', 0, '10:00'], ['p2', 1, '10:00']]);
  assert.equal(fillLocal('The {office} in {town}', { office: 'Yarmouth Club', town: 'Yarmouth' }), 'The Yarmouth Club in Yarmouth');
  assert.deepEqual(missingLocal(fillLocal('{office} · {contact}', { office: 'X' })), ['contact']);
  const when = new Date(kitWhen(item().payload, kitPostsOf(item().payload)[1]));
  assert.equal(when.getDate(), 6);
  assert.equal(when.getHours(), 12);
});

test('adding a kit makes drafts once; a newer version updates only untouched drafts', () => {
  const social = blankSocial();
  assert.equal(kitState(social, item()), 'new');
  const first = addKit(social, item(), { office: 'Yarmouth Club', town: 'Yarmouth', contact: 'hi@y.example' }, { uid, networks: ['bluesky'] });
  assert.equal(first.added, 2);
  Object.assign(social.posts, first.posts);
  const [a, b] = Object.values(social.posts);
  assert.equal(a.text, 'Hello from the Yarmouth Club in Yarmouth');
  assert.equal(a.status, 'draft');
  assert.deepEqual(a.networks, ['bluesky']);
  assert.equal(kitState(social, item()), 'current');
  assert.equal(addKit(social, item(), {}, { uid }).kept, 2, 'adding again changes nothing');
  // The branch rewords one; the hub sends version 2.
  social.posts[b.id] = { ...b, text: 'Our own words', kit: { ...b.kit, edited: true } };
  assert.equal(kitState(social, item(2)), 'behind');
  const v2 = addKit(social, item(2, [{ id: 'p1', day: 0, time: '09:00', text: 'New words for {town}' }, { id: 'p2', day: 2, time: '12:30', text: 'x' }, { id: 'p3', day: 4, time: '16:00', text: 'Thanks' }]), { town: 'Yarmouth' }, { uid });
  assert.deepEqual([v2.added, v2.updated, v2.kept], [1, 1, 1]);
  assert.equal(v2.posts[a.id].text, 'New words for Yarmouth');
  assert.equal(v2.posts[b.id], undefined, 'the reworded post is left alone');
  Object.assign(social.posts, v2.posts);
  assert.equal(kitAdoption(social).campaign.version, 2);
});

test('a hub turns its own campaign posts into a kit with days and times', () => {
  const posts = [
    { text: 'Second', scheduledAt: new Date('2027-10-15T09:00').toISOString(), networks: ['bluesky'] },
    { text: 'First', scheduledAt: new Date('2027-10-01T09:30').toISOString(), networks: [] },
  ];
  const kit = kitFromPosts(posts);
  assert.deepEqual(kit.window, ['2027-10-01', '2027-10-15']);
  assert.deepEqual(kit.posts.map((p) => [p.text, p.day, p.time]), [['First', 0, '09:30'], ['Second', 14, '09:00']]);
  assert.deepEqual(kit.posts[1].networks, ['bluesky']);
});
