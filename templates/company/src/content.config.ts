// The site's content: where each kind of entry lives and what it holds. The fields of each are in src/lib/schema/.
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { post } from './lib/schema/posts';
import { page } from './lib/schema/pages';
import { author, topic } from './lib/schema/people';
import { navigation, settings } from './lib/schema/settings';

const json = (dir: string) => glob({ pattern: '*.json', base: `./src/content/${dir}` });

export const collections = {
  posts: defineCollection({ loader: glob({ pattern: '*.md', base: './src/content/posts' }), schema: post }),
  pages: defineCollection({ loader: json('pages'), schema: page }),
  authors: defineCollection({ loader: json('authors'), schema: author }),
  topics: defineCollection({ loader: json('topics'), schema: topic }),
  navigation: defineCollection({ loader: json('navigation'), schema: navigation }),
  settings: defineCollection({ loader: json('settings'), schema: settings }),
};
