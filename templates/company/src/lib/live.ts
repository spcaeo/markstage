// Which entries are built: not drafts, and not scheduled for later. A Markstage server builds with
// MARKSTAGE_BUILD_TIME, so an entry scheduled for later goes live on its own.
interface WithStatus {
  data: { draft?: boolean; publishAt?: Date };
}
export const isLive = (entry: WithStatus) =>
  entry.data.draft !== true && (!entry.data.publishAt || entry.data.publishAt <= new Date(process.env.MARKSTAGE_BUILD_TIME ?? Date.now()));

/** Newest first. */
export const byDate = (a: { data: { date: Date } }, b: { data: { date: Date } }) => b.data.date.valueOf() - a.data.date.valueOf();
