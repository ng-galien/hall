import assert from "node:assert/strict";
import { test } from "vitest";
import {
  clearRollCallDraft,
  loadRollCallDraft,
  mergeRollCallDraftAttendance,
  saveRollCallDraft,
} from "../src/features/council-meetings/rollCallDraft.ts";

function memoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
}

test("roll-call draft saves, restores, and clears pre-opening attendance, officers, and proxy exceptions", () => {
  const storage = memoryStorage();
  const draft = {
    attendance: [
      {
        id: "draft-m1",
        meetingId: "meeting-9",
        memberId: "m1",
        status: "present",
        proxyHolderMemberId: null,
        proxyDocumentId: null,
        version: 1,
      },
      {
        id: "draft-m2",
        meetingId: "meeting-9",
        memberId: "m2",
        status: "represented",
        proxyHolderMemberId: "m1",
        proxyDocumentId: "doc-1",
        version: 1,
      },
    ],
    officers: { chairMemberId: "m1", secretaryMemberId: "m3" },
    proxyExceptions: [["doc-1", "illness"]],
  };

  saveRollCallDraft("meeting-9", draft, storage);
  assert.deepEqual(loadRollCallDraft("meeting-9", storage), draft);

  clearRollCallDraft("meeting-9", storage);
  assert.equal(loadRollCallDraft("meeting-9", storage), null);
});

test("mergeRollCallDraftAttendance preserves user draft choices while keeping new server-registered proxies", () => {
  const serverStarting = [
    {
      id: "draft-m2",
      meetingId: "meeting-9",
      memberId: "m2",
      status: "represented",
      proxyHolderMemberId: "m1",
      proxyDocumentId: "doc-server",
      version: 1,
    },
    {
      id: "draft-m3",
      meetingId: "meeting-9",
      memberId: "m3",
      status: "represented",
      proxyHolderMemberId: "m1",
      proxyDocumentId: "doc-3",
      version: 1,
    },
  ];
  const draft = {
    attendance: [
      {
        id: "draft-m1",
        meetingId: "meeting-9",
        memberId: "m1",
        status: "present",
        proxyHolderMemberId: null,
        proxyDocumentId: null,
        version: 1,
      },
      {
        id: "draft-m2",
        meetingId: "meeting-9",
        memberId: "m2",
        status: "excused",
        proxyHolderMemberId: null,
        proxyDocumentId: null,
        version: 1,
      },
    ],
    officers: { chairMemberId: null, secretaryMemberId: null },
    proxyExceptions: [],
  };

  const merged = mergeRollCallDraftAttendance(serverStarting, draft, new Set(["m1", "m2", "m3"]));
  const byMember = new Map(merged.map((entry) => [entry.memberId, entry]));
  assert.equal(byMember.get("m1")?.status, "present");
  assert.equal(byMember.get("m2")?.status, "excused");
  assert.equal(byMember.get("m3")?.status, "represented");
});
