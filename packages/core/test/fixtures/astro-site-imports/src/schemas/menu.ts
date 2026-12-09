// Recursive schemas: a menu that holds menus (z.lazy), and a tree written with a getter (zod 4's way).
import { z } from 'astro/zod';

export type MenuItem = { label: string; href?: string; children?: MenuItem[] };

export const menu: z.ZodType<MenuItem> = z.lazy(() =>
  z.object({
    label: z.string(),
    href: z.string().optional(),
    children: z.array(menu).optional(),
  }),
);

export const node = z.object({
  label: z.string(),
  get children() {
    return z.array(node).optional();
  },
});
