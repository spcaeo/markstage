// Preview data for the links in articles: path -> kind, tag, title, short description, date and a small picture.
// Fetched once, on the first hover or focus of an internal link (components/article/link-cards.ts).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { authorMap, formatDate, hrefOf, livePosts, topicMap } from '../lib/article';
import { excerpt } from '../lib/article/text';
import { upload } from '../lib/article/uploads';
import { authorPath } from '../lib/paths';
import { isLive } from '../lib/live';
import { useT } from '../i18n';

/** k: kind (p post, g page, c topic, a author), g: tag label, t: title, e: description, d: date, i: image */
type Card = { k: 'p' | 'g' | 'c' | 'a'; g: string; t: string; e?: string; d?: string; i?: string };

export const GET: APIRoute = async () => {
  const t = useT();
  const [posts, topics, authors, pages] = await Promise.all([livePosts(), topicMap(), authorMap(), getCollection('pages', isLive)]);
  const map: Record<string, Card> = {};

  for (const page of pages) {
    map[page.data.uri] = { k: 'g', g: t('article.cardPage'), t: page.data.title, e: page.data.seo.description ? excerpt(page.data.seo.description) : undefined };
  }
  for (const topic of topics.values()) {
    const n = posts.filter((p) => p.data.topic === topic.id).length;
    map[topic.data.path] = { k: 'c', g: t('article.cardTopic'), t: topic.data.title, e: excerpt(topic.data.description) || t(n === 1 ? 'article.postCountOne' : 'article.postCount', { n }) };
  }
  for (const author of authors.values()) {
    map[authorPath(author.id)] = { k: 'a', g: t('article.cardAuthor'), t: author.data.name, e: excerpt(author.data.bio.split(/\n\s*\n/)[0]) };
  }
  for (const post of posts) {
    map[hrefOf(post, topics)] = {
      k: 'p',
      g: topics.get(post.data.topic)?.data.title ?? t('article.topicLabel'),
      t: post.data.title,
      e: post.data.description ? excerpt(post.data.description) : undefined,
      d: formatDate(post.data.date),
      i: post.data.cover ? upload(post.data.cover.src)?.src : undefined,
    };
  }
  return new Response(JSON.stringify(map), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
