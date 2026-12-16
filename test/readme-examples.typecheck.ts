import { PostValidationError, parseConnectReturn } from '../src/index.js';
import type { CreatePostRequest, ResponseBody, Schemas, AdaptlyPost } from '../src/index.js';

export const readmeExamples = async (adaptly: AdaptlyPost, body: CreatePostRequest, bytes: Uint8Array) => {
  const { accounts } = await adaptly.accounts.list();
  const accountIds = accounts.flatMap((account) => (account.id ? [account.id] : []));
  const created = await adaptly.posts.create({
    text: 'Hello from the SDK',
    contentType: 'TEXT',
    accountIds,
    scheduledAt: '2026-12-01T09:00:00Z',
    timezone: 'Europe/Warsaw',
  });
  const published = await adaptly.posts.publish(created.postId ?? '', { timezone: 'UTC', publishNow: true });
  if (published.awaitingApproval) console.log('Waiting for an Admin or Editor to approve it in AdaptlyPost');
  await adaptly.posts.retry(created.postId ?? '');
  const { labels } = await adaptly.labels.list();
  const acme = labels.find((label) => label.name === 'Acme') ?? (await adaptly.labels.create({ name: 'Acme', color: '#3B82F6' }));
  await adaptly.posts.update(created.postId ?? '', { labelIds: [acme.id] });

  await adaptly.posts.setLabels(created.postId ?? '', { labelIds: [] });
  await adaptly.posts.create({
    text: 'Shipping today',
    contentType: 'TEXT',
    timezone: 'UTC',
    platforms: ['THREADS'],
    threadsConnectionIds: ['<threads account id>'],
    threadsConfigs: [{ connectionId: '<threads account id>', topicTag: 'Product launch' }],
  });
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
  const { postingQueues } = await adaptly.postingQueues.list();
  await adaptly.posts.create({
    text: 'Tip of the week',
    contentType: 'TEXT',
    timezone: 'UTC',
    accountIds,
    queueId: postingQueues[0]?.id,
    queuePosition: 'FIRST',
  });
  const planned = await adaptly.posts.create({
    text: 'Our December issue is out',
    contentType: 'TEXT',
    timezone: 'UTC',
    scheduledAt: '2026-12-10T09:00:00Z',
    accountIds: ['<linkedin account id>', '<manual channel id>'],
    publishManuallyAccountIds: ['<linkedin account id>'],
  });
  const post = await adaptly.posts.get(planned.postId ?? '');
  for (const entry of post.platforms.filter((platform) => platform.publishManually)) {
    await adaptly.posts.markPosted(post.id, entry.id, { postUrl: 'https://example.substack.com/p/december' });
  }
  const live = await adaptly.posts.get('<post id>');
  const youtube = live.platforms.find((entry) => entry.editableFields.includes('TITLE'));
  if (youtube) {
    await adaptly.posts.editPublished(live.id, youtube.id, {
      text: 'New description',
      title: 'New title',
      tags: ['launch', 'demo'],
    });
  }
  await adaptly.posts.create({
    text: 'Launch day',
    contentType: 'TEXT',
    timezone: 'UTC',
    accountIds,
    firstComments: [{ platform: 'THREADS', text: 'Screenshots below', mediaUrls: ['https://cdn.example.com/shot.png'] }],
  });
  const [photo] = await adaptly.media.upload({ fileName: 'launch.jpg', mimeType: 'image/jpeg', data: bytes });
  await adaptly.posts.create({
    text: 'We launched',
    contentType: 'IMAGE',
    timezone: 'UTC',
    accountIds,
    mediaUrls: [photo?.publicUrl ?? ''],
  });
  const link = await adaptly.connectLinks.create({ allowedPlatforms: ['INSTAGRAM'], returnUrl: 'https://app.example.com' });
  const start: string | undefined = link.startUrls?.[0]?.url;
  const result = parseConnectReturn('https://app.example.com?status=connected');
  const ids: string[] | undefined = result?.accountIds;
  const { caption } = await adaptly.ai.generateCaption({ prompt: 'Launch post', platform: 'LINKEDIN' });
  const { jobId } = await adaptly.ai.generateImage({ prompt: 'A rocket made of paper' });
  const image = await adaptly.ai.waitForImage(jobId ?? '');
  const plain = await adaptly.ai.generateCaption({ prompt: 'A holiday greeting', platform: 'LINKEDIN', useBrandKit: false });
  const sketch = await adaptly.ai.generateImage({ prompt: 'A pencil sketch of a lighthouse', useBrandStyle: false });
  for await (const session of adaptly.ai.listAllImageSessions()) console.log(session.images?.map((img) => img.imageUrl));
  try {
    await adaptly.posts.create(body);
  } catch (error) {
    if (error instanceof PostValidationError) for (const issue of error.issues) console.log(issue.platform, issue.code);
  }
  const preview = await adaptly.accounts.movePreview('<account id>', { workspaceId: '<target workspace id>' });
  console.log(preview.movingPostCount, preview.splittingPostCount);
  await adaptly.accounts.move('<account id>', { workspaceId: '<target workspace id>' });
  for await (const comment of adaptly.inbox.comments.listAll({ platforms: ['INSTAGRAM', 'FACEBOOK'], statuses: ['UNREAD'] })) {
    console.log(comment.postPublishedAt, comment.text);
  }
  const thread = await adaptly.inbox.comments.get('<comment id>', { includePostVideo: true });
  console.log(thread.comment.postVideoUrl);
  const workspace = await adaptly.workspaces.create({ name: 'Client B', connectionLimit: 10 });
  const invitation = await adaptly.invitations.send({
    email: 'ana@example.com',
    workspaces: [{ workspaceId: workspace.id, role: 'editor' }],
  });
  const { members } = await adaptly.withWorkspace(workspace.id).members.list();
  const webhook: Schemas['Webhook'] | undefined = undefined;
  const createdType: ResponseBody<'createPost'> = created;
  return { start, ids, caption, image, plain, sketch, webhook, createdType, invitation, members };
};
