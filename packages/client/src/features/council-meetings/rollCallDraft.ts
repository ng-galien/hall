import type { ProxyLimitException } from "@hall/api-contract";
import type { LiveMeetingMemberAttendance } from "../../models/liveMeeting";

export interface RollCallDraft {
  attendance: LiveMeetingMemberAttendance[];
  officers: {
    chairMemberId: string | null;
    secretaryMemberId: string | null;
  };
  proxyExceptions: Array<[string, ProxyLimitException]>;
}

const storageKey = (meetingId: string) => `hall.rollcall.draft.${meetingId}`;

function defaultStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadRollCallDraft(
  meetingId: string,
  storage: Pick<Storage, "getItem"> | null = defaultStorage(),
): RollCallDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey(meetingId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RollCallDraft>;
    if (!Array.isArray(parsed.attendance)) return null;
    return {
      attendance: parsed.attendance,
      officers: {
        chairMemberId: parsed.officers?.chairMemberId ?? null,
        secretaryMemberId: parsed.officers?.secretaryMemberId ?? null,
      },
      proxyExceptions: Array.isArray(parsed.proxyExceptions) ? parsed.proxyExceptions : [],
    };
  } catch {
    return null;
  }
}

export function saveRollCallDraft(
  meetingId: string,
  draft: RollCallDraft,
  storage: Pick<Storage, "setItem"> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(storageKey(meetingId), JSON.stringify(draft));
  } catch {
    return;
  }
}

export function clearRollCallDraft(
  meetingId: string,
  storage: Pick<Storage, "removeItem"> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(storageKey(meetingId));
  } catch {
    return;
  }
}

export function mergeRollCallDraftAttendance(
  serverStarting: LiveMeetingMemberAttendance[],
  draft: RollCallDraft | null,
  activeMemberIds: ReadonlySet<string>,
): LiveMeetingMemberAttendance[] {
  if (!draft) return serverStarting;
  const merged = new Map<string, LiveMeetingMemberAttendance>();
  for (const entry of serverStarting) {
    if (activeMemberIds.has(entry.memberId)) merged.set(entry.memberId, entry);
  }
  for (const entry of draft.attendance) {
    if (activeMemberIds.has(entry.memberId)) merged.set(entry.memberId, entry);
  }
  return [...merged.values()];
}
