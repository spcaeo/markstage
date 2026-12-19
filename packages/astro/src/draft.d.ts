/** The image helper a schema written as a function gets (`({ image }) => z.object({ … })`). */
type SchemaContext = { image: () => unknown };

export interface DraftOptions {
  /**
   * The collection's own schema (a zod schema, or the function `({ image }) => schema`), so the unsaved data gets the
   * same defaults, dates and shape as the saved entry. Leave it out only when the route draws the file's data as it is.
   */
  schema?: unknown | ((ctx: any) => unknown);
  /** The collection's id in markstage.config, when it is not the entry's `collection`. */
  collection?: string;
  /** The entry's id in Markstage (its file name without the extension), when it is not the entry's `id`. */
  id?: string;
}

/**
 * The entry to draw. In the Markstage editor, while somebody has unsaved changes on this page, the same entry with the
 * unsaved data (for that one drawing only); in every other request, and in every build, the entry as it was given.
 */
export function draftOf<T extends { data: unknown }>(entry: T, options?: DraftOptions): Promise<T>;
export type { SchemaContext };
