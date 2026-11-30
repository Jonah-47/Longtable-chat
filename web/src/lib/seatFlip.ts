import type { MasterId, RoomId } from '../types';

/**
 * Determines which seated masters should play the 3D card-flip entrance animation.
 * - First visit to a room (or switching to a new room): flip all seated masters in sequence.
 * - Roster update within the same room: flip ONLY newly added masters so existing seats stay calm.
 * - Unrelated re-renders (same room & same roster): flip none.
 */
export function computeSeatedFlipIds(options: {
  prevRoomId: RoomId | null;
  nextRoomId: RoomId;
  prevMasterIds: MasterId[];
  nextMasterIds: MasterId[];
  visitedRooms?: Set<RoomId>;
}): MasterId[] {
  const { prevRoomId, nextRoomId, prevMasterIds, nextMasterIds, visitedRooms } = options;

  if (prevRoomId !== nextRoomId) {
    // Re-entering a room already visited earlier in the same browser session stays calm
    // unless it's the first time entering this room.
    if (visitedRooms?.has(nextRoomId)) {
      return [];
    }
    return [...nextMasterIds];
  }

  const prevSet = new Set(prevMasterIds);
  return nextMasterIds.filter((id) => !prevSet.has(id));
}
