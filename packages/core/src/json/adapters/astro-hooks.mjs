// Loader hooks (registered by zod.mjs) that let plain Node read an Astro content config.
//
// 1. `astro:content` is a module only Astro's build answers. Here it is answered with a stand-in made from the site's
//    own zod ("astro/zod", else "zod"): defineCollection, `z`, and the two helpers a schema can call, reference() and
//    image(), which return a plain zod string with a marker the adapter reads ("markstage:reference:<collection>",
//    "markstage:image"). `astro:content?from=<file url>` asks for the same module from outside the config.
// 2. On a Node that does not strip TypeScript types by itself (before 22.18), a .ts config is stripped here, so the
//    config does not need a flag. Node 22.18 and newer do it natively and this part stays out of the way, except for
//    a site file that declares a TypeScript `enum` (for `z.nativeEnum`), which only a transform can read.
// 3. An import the site's own build allows and Node does not (resolveSiteFile, below). Astro runs the content config
//    through Vite, which allows an import without its extension (`./schemas/menu`), a folder's index (`./schemas`), a
//    ".js" that is really a ".ts" file (`./spacing.js`), and the aliases of the site's tsconfig (`@/schemas/tone`
//    with `"paths": { "@/*": ["src/*"] }`; Astro adds those to Vite). Asked only after Node's own resolution failed,
//    and only for a file of the site (not one in node_modules), so packages resolve as they always do.

import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCHEME = 'markstage-astro:';

/** Node's type stripping, without its "experimental feature" warning in the server's log (it is Markstage's choice). */
function strip(text, mode) {
  const emit = process.emitWarning;
  process.emitWarning = (warning, ...rest) => (/stripTypeScriptTypes/.test(String(warning?.message ?? warning)) ? undefined : emit.call(process, warning, ...rest));
  try {
    return stripTypeScriptTypes(text, { mode });
  } finally {
    process.emitWarning = emit;
  }
}

export async function resolve(specifier, context, next) {
  if (specifier !== 'astro:content' && !specifier.startsWith('astro:content?')) {
    try {
      return await next(specifier, context);
    } catch (e) {
      const found = resolveSiteFile(specifier, context.parentURL);
      if (!found) throw e;
      return next(found, context);
    }
  }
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
  if (url.startsWith('file:') && /\.m?ts(\?|$)/.test(url)) {
    try {
      const file = fileURLToPath(url.replace(/\?.*$/, ''));
      const text = fs.readFileSync(file, 'utf8');
      const enums = !file.split(/[\\/]/).includes('node_modules') && /(^|[\s;}])(const\s+|declare\s+)?enum\s+[\w$]+\s*\{/m.test(text);
      if (enums || !process.features.typescript) return { format: 'module', source: strip(text, enums ? 'transform' : 'strip'), shortCircuit: true };
    } catch {
      // fall through to Node's own answer
    }
  }
  return next(url, context);
}

// ---- the site's own resolution (3.) ---------------------------------------------------------------------------

// Vite's default `resolve.extensions`, in its order
const EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'];
// a TypeScript file imported with the extension it is compiled to
const TS_FOR = { '.js': ['.ts', '.tsx'], '.mjs': ['.mts'], '.jsx': ['.tsx'] };

const isFile = (f) => {
  try {
    return fs.statSync(f).isFile();
  } catch {
    return false;
  }
};

/** The file `base` names as Vite would find it: as written, with an extension, the ".ts" for a ".js", a folder's index. */
function fileFor(base) {
  if (isFile(base)) return base;
  for (const ext of EXTENSIONS) if (isFile(base + ext)) return base + ext;
  const ext = path.extname(base);
  for (const ts of TS_FOR[ext] ?? []) if (isFile(base.slice(0, -ext.length) + ts)) return base.slice(0, -ext.length) + ts;
  for (const ext2 of EXTENSIONS) if (isFile(path.join(base, `index${ext2}`))) return path.join(base, `index${ext2}`);
  return null;
}

/** A tsconfig's text: JSON with comments and trailing commas. */
function readJsonc(file) {
  const text = fs.readFileSync(file, 'utf8');
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const start = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
      out += text.slice(start, i + 1);
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/** A tsconfig's `paths` and the folder they are relative to, following an `extends` that is a file of the site. */
function aliasesOf(file, depth = 0) {
  let json;
  try {
    json = readJsonc(file);
  } catch {
    return null;
  }
  const dir = path.dirname(file);
  const own = json?.compilerOptions ?? {};
  const parentFile = typeof json?.extends === 'string' && json.extends.startsWith('.') ? path.resolve(dir, json.extends) : null;
  const parent = parentFile && depth < 5 ? aliasesOf(/\.json$/.test(parentFile) ? parentFile : `${parentFile}.json`, depth + 1) : null;
  const paths = own.paths ?? parent?.paths;
  if (!paths || typeof paths !== 'object') return null;
  const base = typeof own.baseUrl === 'string' ? path.resolve(dir, own.baseUrl) : own.paths ? dir : parent.base;
  return { paths, base };
}

// the nearest tsconfig.json of a folder, and its aliases (cached: the loader asks for every import)
const configs = new Map();
function aliasesFor(dir) {
  if (configs.has(dir)) return configs.get(dir);
  const file = path.join(dir, 'tsconfig.json');
  const up = path.dirname(dir);
  const found = isFile(file) ? aliasesOf(file) : up === dir ? null : aliasesFor(up);
  configs.set(dir, found);
  return found;
}

/** The files an alias of the tsconfig may mean for `specifier`, the longest pattern first. */
function aliased(specifier, dir) {
  const a = aliasesFor(dir);
  if (!a) return [];
  const hits = [];
  for (const [pattern, targets] of Object.entries(a.paths)) {
    if (!Array.isArray(targets)) continue;
    const star = pattern.indexOf('*');
    const [pre, post] = star < 0 ? [pattern, ''] : [pattern.slice(0, star), pattern.slice(star + 1)];
    const matches = star < 0 ? specifier === pattern : specifier.startsWith(pre) && specifier.endsWith(post) && specifier.length >= pre.length + post.length;
    if (!matches) continue;
    const middle = star < 0 ? '' : specifier.slice(pre.length, specifier.length - post.length);
    hits.push({ weight: pre.length, files: targets.filter((t) => typeof t === 'string').map((t) => path.resolve(a.base, t.replace('*', middle))) });
  }
  return hits.sort((x, y) => y.weight - x.weight).flatMap((h) => h.files);
}

/**
 * The file URL `specifier`, imported by `parentURL`, names as the site's own build (Vite) would find it, or null when
 * it is not one of those cases (then Node's own error stands). Only for an importer that is a file of the site.
 * @param {string} specifier
 * @param {string | undefined} parentURL
 */
export function resolveSiteFile(specifier, parentURL) {
  if (!parentURL?.startsWith('file:')) return null;
  const parent = fileURLToPath(parentURL.replace(/[?#].*$/, ''));
  if (parent.split(path.sep).includes('node_modules')) return null;
  const dir = path.dirname(parent);
  const bases = specifier.startsWith('./') || specifier.startsWith('../') ? [path.resolve(dir, specifier)] : aliased(specifier, dir);
  for (const base of bases) {
    const hit = fileFor(base);
    if (hit) return pathToFileURL(hit).href;
  }
  return null;
}
