# @adaptlypost/sdk

TypeScript client for the [AdaptlyPost](https://adaptlypost.com) API: posts, posting queues, media, connected accounts, connect links, inbox, webhooks, analytics, AI, workspaces and team members. Every request and response type comes from the API's OpenAPI document, so the editor knows each field and the compiler catches a wrong one.

It runs on Node 20.3+, Bun, Deno, edge runtimes and the browser, with no dependencies.

```sh
npm install @adaptlypost/sdk
```

## Quick start

```ts
import { AdaptlyPost } from '@adaptlypost/sdk';

const adaptly = new AdaptlyPost({ apiKey: process.env.ADAPTLYPOST_API_KEY });

const { accounts } = await adaptly.accounts.list();
console.log(accounts);

const { postId } = await adaptly.posts.create({
  text: 'Hello from the SDK',
  contentType: 'TEXT',
  accountIds: ['<account id from the list>'],
  scheduledAt: '2026-12-01T09:00:00Z',
  timezone: 'Europe/Warsaw',
});
```

Create a key under **Settings → API tokens**. `new AdaptlyPost()` with no `apiKey` reads `ADAPTLYPOST_API_KEY`. A key carries the workspace role it was created with: `adaptly.me()` returns the role and every permission the key holds. `workspace.requiresApproval` is true when the workspace requires approval: there a key that can only draft can still create or publish a post with a time, and it waits for an Admin or Editor.

## Options

| Option        | Default                                    | What it does                                                      |
| ------------- | ------------------------------------------ | ----------------------------------------------------------------- |
| `apiKey`      | `ADAPTLYPOST_API_KEY`                      | API key or OAuth access token                                     |
| `workspaceId` | the key's workspace                        | Sent as `X-Workspace-Id` on every call                            |
| `language`    | none                                       | Language of error messages (`en`, `fr`, `de`, `es`, `pt`, `it`)   |
| `timeoutMs`   | `60000`                                    | Per attempt                                                       |
| `maxRetries`  | `2`                                        | Retries on 429, and on 502, 503, 504 and network errors for reads |
| `baseUrl`     | `https://post.adaptlypost.com/post/api/v1` |                                                                   |
| `fetch`       | `globalThis.fetch`                         | Your own fetch, for proxies or tests                              |

Every method also takes a last `options` argument with `workspaceId`, `timeoutMs`, `maxRetries`, `signal` and `headers` for that one call.

An OAuth token reaches every workspace its member belongs to. List them with `adaptly.workspaces.list()` and pick one per client with `adaptly.withWorkspace(id)`.

Creates are never retried after a 5xx, because the post may already exist. A 429 is always retried, after the `Retry-After` the API sends.

## Posts

```ts
const report = await adaptly.posts.validate(body);
const created = await adaptly.posts.create(body);

for await (const post of adaptly.posts.listAll({ statuses: ['SCHEDULED'] })) {
  console.log(post.id, post.scheduledAt);
}

const published = await adaptly.posts.publish(created.postId, { timezone: 'UTC', publishNow: true });
if (published.awaitingApproval) console.log('Waiting for an Admin or Editor to approve it in AdaptlyPost');
await adaptly.posts.retry(created.postId);

const { labels } = await adaptly.labels.list();
const acme = labels.find((label) => label.name === 'Acme') ?? (await adaptly.labels.create({ name: 'Acme', color: '#3B82F6' }));
await adaptly.posts.update(created.postId, { labelIds: [acme.id] });

await adaptly.posts.setLabels(created.postId, { labelIds: [] });

await adaptly.posts.create({
  text: 'Shipping today',
  contentType: 'TEXT',
  timezone: 'UTC',
  platforms: ['THREADS'],
  threadsConnectionIds: ['<threads account id>'],
  threadsConfigs: [{ connectionId: '<threads account id>', topicTag: 'Product launch' }],
});
```

In a workspace that requires approval, `posts.create` and `posts.publish` save a post that would schedule or publish as a draft waiting for an Admin or Editor to approve it in AdaptlyPost. The response then has `awaitingApproval: true` and `isScheduled: false`: nothing is scheduled or published yet, so don't retry or publish it again. Approving schedules the post for its `scheduledAt`, or publishes it at once when it has none. `posts.bulkSchedule` saves every item that way, with `success: true` and `isScheduled: false` on its row.

### Reddit

```ts
const { subreddits } = await adaptly.accounts.redditSubreddits('<reddit account id>');
const saas = subreddits.find((subreddit) => subreddit.name === 'SaaS');

await adaptly.posts.create({
  text: 'We open-sourced our scheduler. Happy to answer questions.',
  contentType: 'TEXT',
  timezone: 'UTC',
  platforms: ['REDDIT'],
  redditConnectionIds: ['<reddit account id>'],
  redditConfigs: [
    {
      connectionId: '<reddit account id>',
      subreddit: 'SaaS',
      title: 'We open-sourced our scheduler',
      flairId: saas?.flairs[0]?.id,
    },
  ],
});

await adaptly.posts.create({
  text: 'We open-sourced our scheduler. Happy to answer questions.',
  contentType: 'TEXT',
  timezone: 'UTC',
  platforms: ['REDDIT'],
  redditConnectionIds: ['<reddit account id>'],
  redditConfigs: [{ connectionId: '<reddit account id>', target: 'PROFILE', title: 'We open-sourced our scheduler' }],
});
```

`accounts.redditSubreddits` lists the subreddits an account can post to, with what each allows and its flairs. Each Reddit account needs a `redditConfigs` entry with `title` (up to 300 characters) and `subreddit` (the name without `r/`). `target: 'PROFILE'` posts to the account's own profile, `u/<username>`, and needs no `subreddit`. Use it instead of passing `u_<username>` as a subreddit. Whether a profile takes images or video depends on that profile. A subreddit with `isFlairRequired` also needs a `flairId`. `link` adds a public URL and `nsfw` marks the post NSFW. A post that is not a draft is refused with a `BadRequestError` whose `code` is `REDDIT_SUBREDDIT_REQUIRED`, `REDDIT_TITLE_REQUIRED` or `REDDIT_LINK_NOT_PUBLIC`.

### LinkedIn mentions

```ts
const { followers } = await adaptly.accounts.searchLinkedInFollowers('<linkedin page id>', { query: 'Bry Bernabe' });
const mention = followers[0]?.mention;

if (mention) {
  await adaptly.posts.create({
    text: `Welcome to the team, ${mention}`,
    contentType: 'TEXT',
    timezone: 'UTC',
    platforms: ['LINKEDIN'],
    linkedinConnectionIds: ['<linkedin page id>'],
  });
}
```

`accounts.searchLinkedInFollowers` finds the people who follow a LinkedIn company page and returns the `mention` to paste into the post text, such as `@[Bry Bernabe](urn:li:person:aBc_12-xY)`. It takes the id of a company page account. A personal profile or any other account throws a `NotFoundError`. `query` is part of a follower's name: at least 3 characters, no digits, at most one space, and at least 6 characters when it holds a dot or a space. A name search only finds people who follow the page. `query` can also be a profile URL, `https://www.linkedin.com/in/<handle>/`, which finds the person whether they follow or not. LinkedIn gives no name for it, so `mention` is null and you write `@[Full Name](urn:li:person:<id>)` yourself, with the name exactly as their profile shows it. Otherwise LinkedIn posts it as plain text. Company pages are mentioned the same way, `@[Page Name](urn:li:organization:<id>)`, from `accounts.lookupLinkedInOrganization`. Other platforms get the text unchanged, so keep mentions in LinkedIn-only text when a post goes to several platforms.

A `BadRequestError` with `code` `linkedin_follower_query_invalid` means the query breaks the rules above. A `PermissionDeniedError` with `code` `linkedin_follower_mentions_reconnect_required` means the page was connected before AdaptlyPost asked LinkedIn for follower access, and `linkedin_follower_search_forbidden` means LinkedIn refused, usually because whoever connected the page is no longer its admin. Reconnect the page as an admin in both cases. An `InternalServerError` with `code` `linkedin_follower_search_unavailable` means LinkedIn failed or timed out, so try again later.

### Snapchat

```ts
await adaptly.posts.create({
  text: 'Behind the scenes of launch day',
  contentType: 'VIDEO',
  timezone: 'UTC',
  mediaUrls: ['https://cdn.example.com/launch.mp4'],
  platforms: ['SNAPCHAT'],
  snapchatConnectionIds: ['<snapchat account id>', '<second snapchat account id>'],
  snapchatConfigs: [
    { connectionId: '<snapchat account id>', postType: 'SPOTLIGHT' },
    { connectionId: '<second snapchat account id>', storyDuration: 'ONE_WEEK' },
  ],
});
```

Posts go to the account's Snapchat Public Profile. A post takes exactly one `IMAGE` or one `VIDEO`, with no carousels or text-only posts. An image is a JPEG or PNG up to 100 MB, and a video is an MP4 up to 400 MB, 5 seconds to 5 minutes long. An account with no `snapchatConfigs` entry posts a Public Story that stays up for one day. `storyDuration` sets how long a story stays up: `ONE_DAY`, `TWO_DAYS`, `THREE_DAYS` or `ONE_WEEK`. Snapchat drops the text of a story. `postType: 'SPOTLIGHT'` posts the video to Spotlight with the post text, up to 160 characters, as its description. Snapchat reviews a Spotlight before it goes live. A Spotlight on a post without a video throws a `BadRequestError` whose `code` is `SNAPCHAT_SPOTLIGHT_VIDEO_REQUIRED`. The same request fails again, so switch that account to `STORY` or attach a video. A post returns `snapchatPostType` and `snapchatStoryDuration` on its Snapchat platforms. Snapchat has no analytics, so an analytics filter on `SNAPCHAT` returns nothing.

### Posting queues

```ts
const { postingQueues } = await adaptly.postingQueues.list();

await adaptly.posts.create({
  text: 'Tip of the week',
  contentType: 'TEXT',
  timezone: 'UTC',
  accountIds,
  queueId: postingQueues[0].id,
  queuePosition: 'FIRST',
});
```

Queues are set up in the AdaptlyPost app. With `queueId` the post takes the queue's next free time, so send no `scheduledAt`. `queuePosition: 'FIRST'` puts it at the top and moves the rest down; the default is `NEXT_FREE`. `posts.publish` and `posts.bulkSchedule` take the same two fields, and a bulk item can leave out `scheduledAt` when the batch has a `queueId`. `publishNow` with `queueId` is refused. The errors carry a `code`: `posting_queue_not_found` (`NotFoundError`), `posting_queue_has_no_slots` and `posting_queue_full` (`BadRequestError`), and `posting_queue_busy` (`ConflictError`, retry it).

### Post it yourself

```ts
const planned = await adaptly.posts.create({
  text: 'Our December issue is out',
  contentType: 'TEXT',
  timezone: 'UTC',
  scheduledAt: '2026-12-10T09:00:00Z',
  accountIds: ['<linkedin account id>', '<manual channel id>'],
  publishManuallyAccountIds: ['<linkedin account id>'],
});

const post = await adaptly.posts.get(planned.postId);
for (const entry of post.platforms.filter((platform) => platform.publishManually)) {
  await adaptly.posts.markPosted(post.id, entry.id, { postUrl: 'https://example.substack.com/p/december' });
}
```

Manual channels are places AdaptlyPost can't post to, such as Substack. They are created in the app and show up in `accounts.list()` with platform `MANUAL`. Target them with `manualChannelIds` or `accountIds`. `publishManuallyAccountIds` turns connected accounts of the post into ones you post to by hand. When the post is due you get a reminder and the `post.manual_due` webhook fires. Once it is live, `posts.markPosted` takes the platform entry `id` from the post's `platforms` (or `platformId` from `posts.results`) and an optional `postUrl`, the live post's link. An entry that is not waiting throws a `BadRequestError` with `code` `manual_post_not_awaiting`.

### Edit a published post

```ts
const live = await adaptly.posts.get('<post id>');
const youtube = live.platforms.find((entry) => entry.editableFields.includes('TITLE'));
if (youtube) {
  await adaptly.posts.editPublished(live.id, youtube.id, {
    text: 'New description',
    title: 'New title',
    tags: ['launch', 'demo'],
  });
}
```

`posts.editPublished` changes the text of one live post on the platform itself. It takes the platform entry `id` from the post's `platforms` (or `platformId` from `posts.results`) and at least one of `text`, `title` (1 to 100 characters, YouTube and Pinterest) and `tags` (up to 20, YouTube only; they replace every stored tag). Send only the fields in the entry's `editableFields`: `TEXT`, `TITLE` and `TAGS`. It is empty until the entry is `PUBLISHED` by AdaptlyPost, and always empty on platforms whose API cannot edit a published post. YouTube, Pinterest, LinkedIn, Google Business, Mastodon, Telegram and Facebook text and link posts can be edited. Media never changes. It returns the whole post with the new text.

AdaptlyPost asks the platform first and stores the new text only once the platform accepts it, so a refusal leaves the stored post unchanged. `platformPostId` stays the same, so analytics, the inbox and comments keep their link. A YouTube edit spends 51 units of the channel's API quota. It needs the `posts.publish` permission (Admin and Editor), and a key that did not create the post also needs `posts.others`.

Errors carry a `code`. `PostValidationError` means the new text breaks the platform's length rules. `BadRequestError`: `published_post_not_published`, `published_post_edit_unsupported` (the platform doesn't allow it), `published_post_field_unsupported` (drop the field), `published_post_edit_empty`, `published_post_account_disconnected` and `published_post_edit_reconnect_required` (reconnect the account), and `published_post_edit_refused` (`message` says why). `NotFoundError`: `published_post_not_found`. `ConflictError`: `published_post_gone`, the post no longer exists on the platform. `RateLimitError`: `published_post_edit_rate_limited`, retry later. `InternalServerError`: `published_post_edit_unavailable`, the platform did not answer. The SDK does not resend it, since the platform may still have applied the edit, so read the post before you try again.

### First comments with images

```ts
await adaptly.posts.create({
  text: 'Launch day',
  contentType: 'TEXT',
  timezone: 'UTC',
  accountIds,
  firstComments: [{ platform: 'THREADS', text: 'Screenshots below', mediaUrls: ['https://cdn.example.com/shot.png'] }],
});
```

`firstComments[].mediaUrls` takes public HTTPS images, such as `media.upload` URLs: up to 4 on TWITTER, THREADS, BLUESKY and MASTODON, 1 on FACEBOOK and LINKEDIN. INSTAGRAM and YOUTUBE comments refuse images. First comments and `threadReplies` work on THREADS (500 characters each). A Threads account connected before 28 November 2026 needs one reconnect.

`validate` runs every check a create runs and returns the problems without creating anything. `labels.create` adds a label to the workspace and needs the `posts.draft` permission. Names are unique per workspace, so a taken name throws `ConflictError`; take that label from `labels.list` instead. A workspace holds up to 100 labels. `labels.list` returns their ids for `labelIds` on create and update, where an update with `labelIds` replaces the labels of the post and `[]` removes them. `posts.setLabels` replaces the labels of a post in any status, a published one included. Labels never reach a platform. `posts.list({ labelIds })` returns the posts carrying any of them. `threadsConfigs[].topicTag` sets the topic of a Threads post, sent to Threads as `topic_tag`. Unlike a hashtag in the text, the word stays out of the post text. It takes 1 to 50 characters with no periods or ampersands, one topic per post, and thread replies don't carry it. A post returns it as `threadsTopicTag` on its Threads platform. `listAll` pages through the results for you. So do `recurringPosts.listAll`, `analytics.postsAll` and the inbox `listAll` methods.

## Media

```ts
import { readFile } from 'node:fs/promises';

const [photo] = await adaptly.media.upload({
  fileName: 'launch.jpg',
  mimeType: 'image/jpeg',
  data: await readFile('launch.jpg'),
});

await adaptly.posts.create({
  text: 'We launched',
  contentType: 'IMAGE',
  timezone: 'UTC',
  accountIds,
  mediaUrls: [photo.publicUrl],
});
```

`upload` asks for presigned URLs and sends the bytes straight to storage. It takes a `Blob`, an `ArrayBuffer` or a `Uint8Array` (a Node `Buffer` works), or an array of files.

## Connect your clients' accounts

Put your own "Connect Instagram" buttons in your app. Create a link with a `returnUrl`, send the client to a start URL, and read the result when they come back:

```ts
const link = await adaptly.connectLinks.create({
  allowedPlatforms: ['INSTAGRAM'],
  returnUrl: 'https://app.example.com/social/connected?client=42',
});

redirect(link.startUrls[0].url);
```

```ts
import { parseConnectReturn } from '@adaptlypost/sdk';

const result = parseConnectReturn(request.url);
if (result?.status === 'connected') {
  await saveAccounts(clientId, result.accountIds);
} else if (result) {
  showError(result.message ?? result.error);
}
```

The client sees the network's own consent screen, and the tokens stay with AdaptlyPost. `accountIds` are the same ids `accounts.list()` returns. A Facebook or LinkedIn page pick that connects several accounts returns several ids.

## Move an account to another workspace

```ts
const preview = await adaptly.accounts.movePreview('<account id>', { workspaceId: '<target workspace id>' });
console.log(preview.movingPostCount, preview.splittingPostCount);

await adaptly.accounts.move('<account id>', { workspaceId: '<target workspace id>' });
```

The account takes its analytics, inbox, drafts and scheduled posts along. A post shared with accounts that stay is split in two. Recurring posts and RSS feeds keep running without it. Both calls need `accounts.manage` and a key created by an organization owner or admin. A full target workspace throws a `ConflictError` with `code` `workspace_connection_limit_reached`; the preview does not check that limit. Confirm the account and the target workspace with a person before you move it.

## Inbox comments

```ts
for await (const comment of adaptly.inbox.comments.listAll({ platforms: ['INSTAGRAM', 'FACEBOOK'], statuses: ['UNREAD'] })) {
  console.log(comment.postPublishedAt, comment.text);
}

const { comment } = await adaptly.inbox.comments.get('<comment id>', { includePostVideo: true });
console.log(comment.postVideoUrl);
```

`postPublishedAt` is when the commented post was published. `includePostVideo` adds `postVideoUrl`, the video file of the commented Instagram or Facebook post. The URL expires, so download the video soon after the call. It is `null` when the post is not a single video and when Meta returns no URL, for example because of copyrighted audio. All comments on a post share the video, so one call per `platformPostId` is enough. The call can take up to 8 seconds longer.

## Workspaces and team

```ts
const workspace = await adaptly.workspaces.create({ name: 'Client B', connectionLimit: 10 });

const invitation = await adaptly.invitations.send({
  email: 'ana@example.com',
  workspaces: [{ workspaceId: workspace.id, role: 'editor' }],
});

const { members } = await adaptly.withWorkspace(workspace.id).members.list();
```

| Method                                   | What it does                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| `workspaces.create(body)`                | Creates a workspace. Every organization owner and admin becomes its admin |
| `workspaces.delete(id)`                  | Deletes a workspace and everything in it                                  |
| `members.list()`                         | Members of the workspace the call acts in, with their roles               |
| `members.remove(userId)`                 | Removes someone from this workspace only. They stay in the organization   |
| `members.removeFromOrganization(userId)` | Removes someone from the organization and every workspace in it           |
| `invitations.send(body)`                 | Emails an invitation that lasts 7 days                                    |
| `invitations.list(query)` / `listAll()`  | Invitations that include this workspace, newest first                     |
| `invitations.revoke(id)`                 | Revokes a pending invitation                                              |

Creating or deleting a workspace needs an Admin key (`workspace.manage`). Listing members needs `members.read`, and the other member and invitation calls need `members.manage`. Creating or deleting a workspace and removing someone from the organization also need a key created by an organization owner or admin.

Removing someone revokes their API keys and connect links. The API refuses to delete the default workspace, the last one, or one with connected social accounts. It also refuses to remove a member's last workspace, so remove them from the organization instead. When the plan has no room for another workspace or team seat, the call throws a `PermissionDeniedError` with `code` `subscription_required`.

## Webhooks

```ts
import { constructWebhookEvent } from '@adaptlypost/sdk';

app.post('/webhooks/adaptlypost', express.raw({ type: 'application/json' }), async (req, res) => {
  const event = await constructWebhookEvent({
    payload: req.body,
    signature: req.header('x-adaptly-signature'),
    timestamp: req.header('x-adaptly-timestamp'),
    secret: process.env.ADAPTLYPOST_WEBHOOK_SECRET,
  });
  console.log(event.event, event.data);
  res.sendStatus(200);
});
```

Verify against the raw body, before any JSON parser touches it. Deliveries older than five minutes fail verification. Change that with `toleranceSeconds`. `verifyWebhookSignature` returns a boolean instead of throwing.

## AI

```ts
const { caption } = await adaptly.ai.generateCaption({ prompt: 'Launch post for our new app', platform: 'LINKEDIN' });

const { jobId } = await adaptly.ai.generateImage({ prompt: 'A rocket made of paper' });
const image = await adaptly.ai.waitForImage(jobId);

const plain = await adaptly.ai.generateCaption({ prompt: 'A holiday greeting', platform: 'LINKEDIN', useBrandKit: false });
const sketch = await adaptly.ai.generateImage({ prompt: 'A pencil sketch of a lighthouse', useBrandStyle: false });

for await (const session of adaptly.ai.listAllImageSessions()) {
  console.log(
    session.name,
    session.images?.map((img) => img.imageUrl)
  );
}
```

Captions follow the workspace's brand kit (name, audience, voice, words to avoid, hashtags) and images take its colours and image guidelines, when the workspace has one. Set up in the AdaptlyPost app. Send `useBrandKit: false` to `generateCaption` or `refineCaption`, or `useBrandStyle: false` to `generateImage`, to leave it out.

Generating spends AI credits. `waitForImage` polls every 2 seconds for up to 3 minutes. `listImageSessions` and `listAllImageSessions` read the member's earlier image studio sessions, newest first, for free; pass an `imageUrl` in `mediaUrls` to post it.

## Errors

Every failure is an `AdaptlyPostError`. A response from the API is an `APIError` with `status`, `code`, `body` and `requestId`. The subclasses let you catch what you can act on:

| Class                      | When                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `PostValidationError`      | A post was refused. `issues` lists every problem, per platform                                                      |
| `BadRequestError`          | Any other 400                                                                                                       |
| `AuthenticationError`      | 401: missing, revoked or expired key                                                                                |
| `InsufficientCreditsError` | 402: out of AI credits                                                                                              |
| `PermissionDeniedError`    | 403. `code` is `permission_denied` (see `requiredPermission`), `subscription_required` or `workspace_access_denied` |
| `NotFoundError`            | 404                                                                                                                 |
| `ConflictError`            | 409                                                                                                                 |
| `RateLimitError`           | 429 after the retries ran out                                                                                       |
| `InternalServerError`      | 5xx                                                                                                                 |
| `APIConnectionError`       | The API could not be reached. `APITimeoutError` when it timed out                                                   |

```ts
try {
  await adaptly.posts.create(body);
} catch (error) {
  if (error instanceof PostValidationError) {
    for (const issue of error.issues) console.log(issue.platform, issue.code, issue.message);
  } else throw error;
}
```

## Types

Every request and response type is exported, along with the raw generated `paths`, `operations` and `components`:

```ts
import type { Post, CreatePostRequest, Schemas, RequestBody, ResponseBody } from '@adaptlypost/sdk';

type Webhook = Schemas['Webhook'];
type CreatedPost = ResponseBody<'createPost'>;
```

## Development

`pnpm generate` downloads the OpenAPI document from production and rewrites `src/generated/openapi.ts`. Run it when the API changes, then `pnpm typecheck` shows every method the change affects.

```sh
pnpm generate && pnpm typecheck && pnpm test && pnpm build
```

## Releasing

Bump `version` in `package.json`, commit, and push a tag with a leading `v`, such as `v0.2.0`. The release workflow type-checks, tests, builds and publishes to npm through trusted publishing, so no npm token lives in the repository.
