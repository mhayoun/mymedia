// An album whose link was stopped stays visible while a folder that holds it (its category, the whole
// library) is shared by a link too: which ones, to tell where to stop them.

/** Not a failure: the folder stays visible through a link set higher up. The message says where to stop it. */
export class StillSharedError extends Error {}

/** The folders that hold `id`, from the nearest up to the whole library (`rootId`) included. */
export function foldersAbove(id: string, parentOf: (id: string) => string | undefined, rootId: string): string[] {
  const above: string[] = []
  if (id === rootId) return above
  for (let p = parentOf(id); p && p !== rootId && !above.includes(p); p = parentOf(p)) above.push(p)
  return [...above, rootId]
}

/**
 * Those of `above` that carry the link themselves. `exact`: Google told which links are inherited; otherwise
 * only the highest one shared is sure to be where the link was set.
 */
export async function linkSources(
  above: string[],
  permissionOf: (id: string) => Promise<{ inherited: boolean } | null>,
  exact: boolean,
): Promise<string[]> {
  const perms = await Promise.all(above.map((id) => permissionOf(id).catch(() => null)))
  const own = above.filter((_, i) => perms[i] && !perms[i].inherited)
  return exact ? own : own.slice(-1)
}
