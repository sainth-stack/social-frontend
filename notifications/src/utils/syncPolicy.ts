export function remoteWinsDeletion(remoteTime: string, deletedAt: string | null): boolean {
  if (!deletedAt) return false;
  const remote = Date.parse(remoteTime);
  const deleted = Date.parse(deletedAt);
  return Number.isFinite(remote) && Number.isFinite(deleted) && remote > deleted;
}