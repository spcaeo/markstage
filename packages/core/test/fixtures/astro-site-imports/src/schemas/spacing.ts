import { z } from 'astro/zod';

export const spacing = z.enum(['normal', 'extra-wide']).default('normal');
