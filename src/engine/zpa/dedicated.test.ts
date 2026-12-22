import { describe, expect, it } from "vitest";
import { assessGroups, type SegmentView } from "./dedicated";

function segment(name: string, domain: string, groupId: string): SegmentView {
  return { id: name, name, domains: [domain], serverGroupIds: [], connectorGroupIds: [groupId] };
}

describe("assessGroups", () => {
  it("fails a group shared with a non-PACS application", () => {
    const groups = assessGroups(
      [segment("Visage", "visage.example.com", "g1"), segment("Other", "files.example.com", "g1")],
      [{ id: "g1", name: "pacs", connectorCount: 3 }],
      ["visage.example.com"],
    );
    expect(groups[0]?.dedicated).toBe(false);
  });

  it("keeps a group dedicated when only PACS segments use it", () => {
    const groups = assessGroups(
      [segment("Visage", "visage.example.com", "g1")],
      [{ id: "g1", name: "pacs", connectorCount: 3 }],
      ["reader.visage.example.com"],
    );
    expect(groups[0]?.dedicated).toBe(true);
    expect(groups[0]?.connectorCount).toBe(3);
  });
});
