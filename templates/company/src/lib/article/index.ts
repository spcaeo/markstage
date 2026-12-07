// Reading the site's posts, topics and authors for the pages of the articles area.
import { getCollection, type CollectionEntry } from 'astro:content';
import { isLive, byDate } from '../live';
import { postPath } from '../paths';

export type Post = CollectionEntry<'posts'>;
export type Topic = CollectionEntry<'topics'>;
export type Author = CollectionEntry<'authors'>;

/** Every live post, newest first. */
export async function livePosts(): Promise<Post[]> {
  return (await getCollection('posts', isLive)).sort(byDate);
}
export async function topicMap(): Promise<Map<string, Topic>> {
  return new Map((await getCollection('topics')).map((t) => [t.id, t]));
}
export async function authorMap(): Promise<Map<string, Author>> {
  return new Map((await getCollection('authors')).map((a) => [a.id, a]));
}

export const slugOf = (post: Post) => post.data.slug ?? post.id;

/** A post's address: its topic's path, then its slug. */
export function hrefOf(post: Post, topics: Map<string, Topic>): string {
  const topic = topics.get(post.data.topic);
  if (!topic) throw new Error(`Post "${post.id}" names the topic "${post.data.topic}", which src/content/topics/ does not have`);
  return postPath(topic.data.path, slugOf(post));
}

/** A topic's posts: the ones its `order` names first, in that order, then the rest newest first. */
export function inTopic(topic: Topic, posts: Post[]): Post[] {
  const own = posts.filter((p) => p.data.topic === topic.id);
  const rank = (p: Post) => {
    const i = topic.data.order.indexOf(slugOf(p));
    return i === -1 ? Infinity : i;
  };
  return [...own].sort((a, b) => rank(a) - rank(b) || byDate(a, b));
}

/** "Read next": other posts of the same topic first (hand-picked ones before the rest), then the newest of other topics. */
export function readNext(post: Post, posts: Post[], count = 3): Post[] {
  const others = posts.filter((p) => p.id !== post.id);
  const picked = post.data.readNext.map((slug) => others.find((p) => slugOf(p) === slug)).filter((p): p is Post => !!p);
  const same = others.filter((p) => p.data.topic === post.data.topic && !picked.includes(p));
  const rest = others.filter((p) => p.data.topic !== post.data.topic && !picked.includes(p));
  return [...picked, ...same, ...rest].slice(0, count);
}

/** A date as the copy's own language writes it, in UTC so a build in any time zone prints the same day. */
export function formatDate(date: Date, locale = 'en-US'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

/** True when a post was changed more than a day after it was published. */
export const wasUpdated = (post: Post) => !!post.data.modified && post.data.modified.valueOf() - post.data.date.valueOf() > 86_400_000;
