import { AdaptlyPost, BadRequestError, ConflictError } from '../src/index.js';
import type { CreatePostRequest } from '../src/index.js';
import { fakeFetch, json, noSleep } from './fake-fetch.js';

const client = (fetch: typeof globalThis.fetch) => new AdaptlyPost({ apiKey: 'adaptly_test', fetch, sleep: noSleep });

describe('listAll', () => {
  it('walks posts page by page with offsets', async () => {
    const { fetch, calls } = fakeFetch(
      () => json(200, { posts: [{ id: 'p1' }, { id: 'p2' }], total: 3, hasMore: true }),
      () => json(200, { posts: [{ id: 'p3' }], total: 3, hasMore: false })
    );

    const ids: (string | undefined)[] = [];
    for await (const post of client(fetch).posts.listAll({ limit: 2 })) ids.push(post.id);

    expect(ids).toEqual(['p1', 'p2', 'p3']);
    expect(calls.map((call) => call.url.searchParams.get('offset'))).toEqual(['0', '2']);
  });

  it('follows inbox cursors until the last page', async () => {
    const { fetch, calls } = fakeFetch(
      () => json(200, { comments: [{ id: 'c1' }], hasMore: true, nextCursor: 'next-1' }),
      () => json(200, { comments: [{ id: 'c2' }], hasMore: false, nextCursor: null })
    );

    const ids: (string | undefined)[] = [];
    for await (const comment of client(fetch).inbox.comments.listAll({ limit: 1 })) ids.push(comment.id);

    expect(ids).toEqual(['c1', 'c2']);
    expect(calls.map((call) => call.url.searchParams.get('cursor'))).toEqual([null, 'next-1']);
  });
});

describe('inbox.comments.get', () => {
  it('asks for the post video only when told to', async () => {
    const { fetch, calls } = fakeFetch(
      () => json(200, { comment: { id: 'c1' }, parent: null, replies: [] }),
      () => json(200, { comment: { id: 'c1', postVideoUrl: 'https://video.example.com/reel.mp4' }, parent: null, replies: [] })
    );
    const { comments } = client(fetch).inbox;

    await comments.get('c1');
    const thread = await comments.get('c1', { includePostVideo: true });

    expect(calls.map((call) => call.url.search)).toEqual(['', '?includePostVideo=true']);
    expect(thread.comment.postVideoUrl).toBe('https://video.example.com/reel.mp4');
  });
});

describe('media.upload', () => {
  it('asks for upload URLs, puts the bytes and returns the public URL', async () => {
    const { fetch, calls } = fakeFetch(
      () =>
        json(201, {
          urls: [
            {
              fileName: 'photo.jpg',
              uploadUrl: 'https://uploads.example.com/put/photo.jpg?sig=1',
              publicUrl: 'https://cdn.adaptlypost.com/photo.jpg',
              key: 'k1',
            },
          ],
        }),
      () => new Response(null, { status: 200 })
    );

    const uploaded = await client(fetch).media.upload({
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      data: new Uint8Array([1, 2, 3]),
    });

    expect(uploaded).toEqual([{ fileName: 'photo.jpg', publicUrl: 'https://cdn.adaptlypost.com/photo.jpg', key: 'k1' }]);
    expect(calls[0]?.body).toEqual({ files: [{ fileName: 'photo.jpg', mimeType: 'image/jpeg' }] });
    expect(calls[1]?.method).toBe('PUT');
    expect(calls[1]?.url.toString()).toBe('https://uploads.example.com/put/photo.jpg?sig=1');
    expect(calls[1]?.headers.get('content-type')).toBe('image/jpeg');
    expect(calls[1]?.headers.get('authorization')).toBeNull();
  });
});

describe('ai.listImageSessions', () => {
  it('lists studio sessions with paging', async () => {
    const session = {
      id: 's1',
      name: null,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T10:00:00.000Z',
      images: [{ id: 'i1', imageUrl: 'https://cdn.adaptlypost.com/i1.png', prompt: 'a red bike', createdAt: '2026-12-02T10:00:00.000Z' }],
    };
    const { fetch, calls } = fakeFetch(() => json(200, { sessions: [session], total: 1, hasMore: false }));

    const { sessions } = await client(fetch).ai.listImageSessions({ limit: 10, offset: 5 });

    expect(sessions?.[0]?.images?.[0]?.imageUrl).toBe('https://cdn.adaptlypost.com/i1.png');
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/ai/images');
    expect(calls[0]?.url.searchParams.get('limit')).toBe('10');
    expect(calls[0]?.url.searchParams.get('offset')).toBe('5');
  });

  it('walks every session across pages', async () => {
    const { fetch, calls } = fakeFetch(
      () => json(200, { sessions: [{ id: 's1', images: [] }], total: 2, hasMore: true }),
      () => json(200, { sessions: [{ id: 's2', images: [] }], total: 2, hasMore: false })
    );

    const ids: (string | undefined)[] = [];
    for await (const session of client(fetch).ai.listAllImageSessions({ limit: 1 })) ids.push(session.id);

    expect(ids).toEqual(['s1', 's2']);
    expect(calls.map((call) => call.url.searchParams.get('offset'))).toEqual(['0', '1']);
  });
});

describe('ai.waitForImage', () => {
  it('polls the job until it completes', async () => {
    const { fetch, calls } = fakeFetch(
      () => json(200, { jobId: 'j1', status: 'generating' }),
      () => json(200, { jobId: 'j1', status: 'completed', imageUrl: 'https://cdn.adaptlypost.com/i.png' })
    );

    const job = await client(fetch).ai.waitForImage('j1', { intervalMs: 1 });

    expect(job.imageUrl).toBe('https://cdn.adaptlypost.com/i.png');
    expect(calls).toHaveLength(2);
  });

  it('throws the reason of a failed job', async () => {
    const { fetch } = fakeFetch(() => json(200, { jobId: 'j1', status: 'failed', error: 'Prompt refused' }));

    await expect(client(fetch).ai.waitForImage('j1')).rejects.toThrow('Prompt refused');
  });
});

describe('connectLinks', () => {
  it('creates a direct link with a return URL', async () => {
    const { fetch, calls } = fakeFetch(() => json(201, { url: 'https://adaptlypost.com/connect/tok', token: 'tok', startUrls: [] }));

    await client(fetch).connectLinks.create({ allowedPlatforms: ['INSTAGRAM'], returnUrl: 'https://app.example.com/back' });

    expect(calls[0]?.url.pathname).toBe('/post/api/v1/connect-links');
    expect(calls[0]?.body).toEqual({ allowedPlatforms: ['INSTAGRAM'], returnUrl: 'https://app.example.com/back' });
  });

  it('escapes path segments', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { success: true }));

    await client(fetch).connectLinks.revoke('a/b');

    expect(calls[0]?.url.pathname).toBe('/post/api/v1/connect-links/a%2Fb');
  });
});

describe('workspaces', () => {
  it('creates a workspace', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(201, {
        id: 'w2',
        name: 'Client B',
        description: null,
        organizationId: 'o1',
        isDefault: false,
        connectionLimit: 5,
        createdAt: '2026-11-18T09:00:00Z',
      })
    );

    const workspace = await client(fetch).workspaces.create({ name: 'Client B', connectionLimit: 5 });

    expect(workspace.id).toBe('w2');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/workspaces');
    expect(calls[0]?.body).toEqual({ name: 'Client B', connectionLimit: 5 });
  });

  it('deletes a workspace', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { success: true }));

    await client(fetch).workspaces.delete('w/2');

    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/workspaces/w%2F2');
  });
});

describe('labels', () => {
  it('lists the labels of the workspace', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { labels: [{ id: 'label-acme', name: 'Acme', color: '#3B82F6' }] }));

    const { labels } = await client(fetch).labels.list();

    expect(labels.map((label) => label.name)).toEqual(['Acme']);
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/labels');
  });

  it('creates a label in the workspace', async () => {
    const { fetch, calls } = fakeFetch(() => json(201, { id: 'label-acme', name: 'Acme', color: '#3B82F6' }));

    const label = await client(fetch).labels.create({ name: 'Acme', color: '#3b82f6' });

    expect(label.id).toBe('label-acme');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/labels');
    expect(calls[0]?.body).toEqual({ name: 'Acme', color: '#3b82f6' });
  });

  it('replaces the labels of a post in any status', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(200, { id: 'post-1', status: 'COMPLETED', labels: [{ id: 'label-acme', name: 'Acme', color: '#3B82F6' }] })
    );

    const post = await client(fetch).posts.setLabels('post-1', { labelIds: ['label-acme'] });

    expect(post.labels.map((label) => label.id)).toEqual(['label-acme']);
    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-posts/post-1/labels');
    expect(calls[0]?.body).toEqual({ labelIds: ['label-acme'] });
  });

  it('filters posts by label', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { posts: [], total: 0, hasMore: false }));

    await client(fetch).posts.list({ labelIds: ['label-acme', 'label-globex'] });

    expect(calls[0]?.url.searchParams.getAll('labelIds')).toEqual(['label-acme', 'label-globex']);
  });
});

describe('postingQueues', () => {
  it('lists the queues with their upcoming times', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(200, {
        postingQueues: [
          {
            id: 'q1',
            createdAt: '2026-12-01T09:00:00Z',
            name: 'Weekdays',
            timezone: 'Europe/Warsaw',
            status: 'ACTIVE',
            slots: [{ weekday: 'MONDAY', minuteOfDay: 540 }],
            queuedPostCount: 2,
            upcomingSlots: ['2026-12-07T08:00:00Z'],
          },
        ],
      })
    );

    const { postingQueues } = await client(fetch).postingQueues.list({ upcomingSlotsLimit: 3 });

    expect(postingQueues.map((queue) => queue.upcomingSlots)).toEqual([['2026-12-07T08:00:00Z']]);
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/posting-queues');
    expect(calls[0]?.url.searchParams.get('upcomingSlotsLimit')).toBe('3');
  });
});

describe('manual channels', () => {
  it('marks a platform entry posted with the live link', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { id: 'post-1', status: 'COMPLETED' }));

    await client(fetch).posts.markPosted('post-1', 'pp/1', { postUrl: 'https://example.substack.com/p/launch' });

    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-posts/post-1/platforms/pp%2F1/mark-posted');
    expect(calls[0]?.body).toEqual({ postUrl: 'https://example.substack.com/p/launch' });
  });
});

describe('published post edits', () => {
  it('patches the live entry with the new text, title and tags', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { id: 'post-1', status: 'COMPLETED' }));

    await client(fetch).posts.editPublished('post-1', 'pp/1', { text: 'New description', title: 'New title', tags: ['launch'] });

    expect(calls[0]?.method).toBe('PATCH');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-posts/post-1/platforms/pp%2F1');
    expect(calls[0]?.body).toEqual({ text: 'New description', title: 'New title', tags: ['launch'] });
  });

  it('does not resend an edit the platform may have applied before it stopped answering', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(502, { statusCode: 502, code: 'published_post_edit_unavailable', message: 'YouTube did not answer' })
    );

    const failure = client(fetch).posts.editPublished('post-1', 'pp-1', { text: 'New caption' });

    await expect(failure).rejects.toMatchObject({ name: 'InternalServerError', code: 'published_post_edit_unavailable' });
    expect(calls).toHaveLength(1);
  });
});

describe('snapchat', () => {
  it('sends a Spotlight once and surfaces a post without a video as a bad request with its code', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(400, { statusCode: 400, code: 'SNAPCHAT_SPOTLIGHT_VIDEO_REQUIRED', message: 'A Spotlight needs a video' })
    );
    const body: CreatePostRequest = {
      text: 'Launch day',
      contentType: 'IMAGE',
      timezone: 'UTC',
      mediaUrls: ['https://cdn.example.com/launch.jpg'],
      platforms: ['SNAPCHAT'],
      snapchatConnectionIds: ['snap-1'],
      snapchatConfigs: [{ connectionId: 'snap-1', postType: 'SPOTLIGHT' }],
    };

    const creating = client(fetch).posts.create(body);

    await expect(creating).rejects.toMatchObject({ constructor: BadRequestError, status: 400, code: 'SNAPCHAT_SPOTLIGHT_VIDEO_REQUIRED' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-posts');
    expect(calls[0]?.body).toEqual(body);
  });
});

describe('accounts', () => {
  it('lists the subreddits of a Reddit account', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(200, {
        subreddits: [
          {
            name: 'SaaS',
            allowImages: true,
            allowVideos: false,
            allowGalleries: true,
            isFlairRequired: true,
            flairs: [{ id: 'f1', text: 'Launch' }],
          },
        ],
      })
    );

    const { subreddits } = await client(fetch).accounts.redditSubreddits('acc-1');

    expect(subreddits.map((subreddit) => subreddit.flairs[0]?.id)).toEqual(['f1']);
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-accounts/acc-1/reddit-subreddits');
  });

  it('searches the followers of a LinkedIn company page by name', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(200, {
        followers: [
          {
            id: 'aBc_12-xY',
            urn: 'urn:li:person:aBc_12-xY',
            firstName: 'Bry',
            lastName: 'Bernabe',
            headline: 'Growth at Example',
            mention: '@[Bry Bernabe](urn:li:person:aBc_12-xY)',
          },
        ],
      })
    );

    const { followers } = await client(fetch).accounts.searchLinkedInFollowers('acc-1', { query: 'Bry Bernabe' });

    expect(followers.map((follower) => follower.mention)).toEqual(['@[Bry Bernabe](urn:li:person:aBc_12-xY)']);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-accounts/acc-1/linkedin-followers');
    expect(calls[0]?.url.searchParams.get('query')).toBe('Bry Bernabe');
  });

  it('previews a move with the target workspace in the query', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(200, {
        id: 'acc-1',
        platform: 'LINKEDIN',
        displayName: 'Acme',
        workspaceId: 'w2',
        movingPostCount: 4,
        splittingPostCount: 1,
      })
    );

    const preview = await client(fetch).accounts.movePreview('acc-1', { workspaceId: 'w2' });

    expect(preview.splittingPostCount).toBe(1);
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-accounts/acc-1/move-preview');
    expect(calls[0]?.url.searchParams.get('workspaceId')).toBe('w2');
  });

  it('moves an account once and surfaces a full target workspace as a conflict', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(409, { message: 'The workspace has used its connection limit', code: 'workspace_connection_limit_reached' })
    );

    const moving = client(fetch).accounts.move('acc-1', { workspaceId: 'w2' });

    await expect(moving).rejects.toBeInstanceOf(ConflictError);
    await expect(moving).rejects.toMatchObject({ code: 'workspace_connection_limit_reached' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/social-accounts/acc-1/move');
    expect(calls[0]?.body).toEqual({ workspaceId: 'w2' });
  });
});

describe('members', () => {
  it('lists the members of the workspace', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(200, {
        members: [
          {
            userId: 'u1',
            email: 'ana@example.com',
            firstName: 'Ana',
            lastName: null,
            role: 'editor',
            organizationRoles: ['org-member'],
            joinedAt: '2026-11-01T09:00:00Z',
          },
        ],
      })
    );

    const { members } = await client(fetch).members.list();

    expect(members.map((member) => member.role)).toEqual(['editor']);
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/members');
  });

  it('removes a member from the workspace', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { success: true }));

    await client(fetch).members.remove('u1');

    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/members/u1');
  });

  it('removes a member from the organization', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { success: true }));

    await client(fetch).members.removeFromOrganization('u1');

    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/organization/members/u1');
  });
});

describe('invitations', () => {
  const invitation = {
    id: 'i1',
    email: 'ana@example.com',
    organizationId: 'o1',
    organizationRole: 'org-member',
    status: 'pending',
    workspaces: [{ workspaceId: 'w1', workspaceName: 'Main', role: 'editor' }],
    expiresAt: '2026-11-25T09:00:00Z',
    createdAt: '2026-11-18T09:00:00Z',
  };

  it('sends an invitation', async () => {
    const { fetch, calls } = fakeFetch(() => json(201, invitation));

    const sent = await client(fetch).invitations.send({
      email: 'ana@example.com',
      workspaces: [{ workspaceId: 'w1', role: 'editor' }],
      creditAllowance: { mode: 'MONTHLY', monthlyAmount: 100 },
    });

    expect(sent.status).toBe('pending');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/invitations');
    expect(calls[0]?.body).toEqual({
      email: 'ana@example.com',
      workspaces: [{ workspaceId: 'w1', role: 'editor' }],
      creditAllowance: { mode: 'MONTHLY', monthlyAmount: 100 },
    });
  });

  it('lists invitations with paging', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { invitations: [invitation], total: 1, hasMore: false }));

    const { invitations } = await client(fetch).invitations.list({ limit: 10, offset: 5 });

    expect(invitations).toHaveLength(1);
    expect(calls[0]?.url.searchParams.get('limit')).toBe('10');
    expect(calls[0]?.url.searchParams.get('offset')).toBe('5');
  });

  it('walks every invitation with offsets', async () => {
    const { fetch, calls } = fakeFetch(
      () => json(200, { invitations: [invitation], total: 2, hasMore: true }),
      () => json(200, { invitations: [{ ...invitation, id: 'i2' }], total: 2, hasMore: false })
    );

    const ids: string[] = [];
    for await (const item of client(fetch).invitations.listAll({ limit: 1 })) ids.push(item.id);

    expect(ids).toEqual(['i1', 'i2']);
    expect(calls.map((call) => call.url.searchParams.get('offset'))).toEqual(['0', '1']);
  });

  it('revokes an invitation', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { ...invitation, status: 'revoked' }));

    const revoked = await client(fetch).invitations.revoke('i1');

    expect(revoked.status).toBe('revoked');
    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe('/post/api/v1/invitations/i1');
  });
});
