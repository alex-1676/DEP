const TREE_PREFIX = 'tree:';

export type Room =
  | { kind: 'page'; pageId: string }
  | { kind: 'tree'; teamspaceId: string };

export function parseRoom(documentName: string): Room {
  if (documentName.startsWith(TREE_PREFIX)) {
    return { kind: 'tree', teamspaceId: documentName.slice(TREE_PREFIX.length) };
  }
  return { kind: 'page', pageId: documentName };
}

export function treeRoomName(teamspaceId: string): string {
  return TREE_PREFIX + teamspaceId;
}
