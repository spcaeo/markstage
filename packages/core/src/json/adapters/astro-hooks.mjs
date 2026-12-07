// Loader hooks (registered by zod.mjs) that let plain Node read an Astro content config.
//
// 1. `astro:content` is a module only Astro's build answers. Here it is answered with a stand-in made from the site's
//    own zod ("astro/zod", else "zod"): defineCollection, `z`, and the two helpers a schema can call, reference() and
//    image(), which return a plain zod string with a marker the adapter reads ("markstage:reference:<collection>",
//    "markstage:image"). `astro:content?from=<file url>` asks for the same module from outside the config.
// 2. On a Node that does not strip TypeScript types by itself (before 22.18), a .ts config is stripped here, so the
//    config does not need a flag. Node 22.18 and newer do it natively and this part stays out of the way.

import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const SCHEME = 'markstage-astro:';

export async function resolve(specifier, context, next) {
  if (specifier !== 'astro:content' && !specifier.startsWith('astro:content?')) return next(specifier, context);
  const from = specifier.includes('?from=') ? decodeURIComponent(specifier.split('?from=')[1]) : context.parentURL;
  let found;
  for (const name of ['astro/zod', 'zod']) {
    try {
      found = await next(name, { ...context, parentURL: from });
      break;
    } catch {
      // try the next name
    }
  }
  if (!found) throw new Error('astro:content needs zod: neither "astro/zod" nor "zod" can be found from the site.');
  return { url: `${SCHEME}content?zod=${encodeURIComponent(found.url)}`, format: 'module', shortCircuit: true };
}

export async function load(url, context, next) {
  if (url.startsWith(SCHEME)) {
    const zod = new URL(url).searchParams.get('zod');
    const source = `import * as mod from ${JSON.stringify(zod)};
export const z = mod.z ?? mod;
export const defineCollection = (collection) => collection;
export const reference = (collection) => z.string().describe('markstage:reference:' + collection);
export const image = () => z.string().describe('markstage:image');
const unavailable = (name) => () => { throw new Error(name + '() runs inside Astro, not while Markstage reads the content config.'); };
export const getCollection = unavailable('getCollection');
export const getEntry = unavailable('getEntry');
export const getEntries = unavailable('getEntries');
`;
    return { format: 'module', source, shortCircuit: true };
  }
  if (!process.features.typescript && url.startsWith('file:') && /\.m?ts(\?|$)/.test(url)) {
    try {
      const file = fileURLToPath(url.replace(/\?.*$/, ''));
      return { format: 'module', source: stripTypeScriptTypes(fs.readFileSync(file, 'utf8'), { mode: 'strip' }), shortCircuit: true };
    } catch {
      // fall through to Node's own answer
    }
  }
  return next(url, context);
}
