import { z } from 'astro/zod';

export const layout = z.union([z.literal('grid'), z.literal('list-view')]).optional();
