import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchesPerson, parseSplitRule, ruleAppliesToChat, splitWithRule, type SplitRule } from "./spin.rules.js";
import type { Member } from "./spin.types.js";

function makeMembers(count: number): Member[] {
  return Array.from({ length: count }, (_, index) => ({ id: String(index + 1), name: `User ${index + 1}` }));
}

const members: Member[] = [
  { id: "100", name: "Hein Thu Aung", username: "heinthu" },
  { id: "101", name: "Aung Htoo Pyae 🍅" },
  { id: "102", name: "Aung Thanlwin Oo" },
  { id: "103", name: "Hein Htet Aung" },
  { id: "200", name: "Khant Chaw May" },
  { id: "201", name: "Aye" },
  ...makeMembers(34),
];

const rule: SplitRule = {
  me: "@heinthu",
  friends: ["Aung Htoo Pyae", "Aung Thanlwin Oo", "103"],
  minFriends: 2,
  avoid: ["Khant Chaw May", "Aye"],
  chats: [],
};

describe("splitWithRule", () => {
  it("always puts me with 2 friends and without avoided members", () => {
    for (let run = 0; run < 200; run++) {
      const { teams } = splitWithRule(members, 8, 5, rule);
      const myTeam = teams.find((team) => team.some((member) => member.id === "100"));
      assert.ok(myTeam);
      const ids = myTeam.map(({ id }) => id);
      assert.ok(ids.filter((id) => ["101", "102", "103"].includes(id)).length >= 2);
      assert.ok(!ids.includes("200") && !ids.includes("201"));
      assert.equal(new Set(teams.flat().map(({ id }) => id)).size, members.length);
    }
  });

  it("splits normally when there is no rule or I am not in the wheel", () => {
    assert.equal(splitWithRule(makeMembers(10), 2, 5, null).teams.flat().length, 10);
    assert.equal(splitWithRule(makeMembers(10), 2, 5, rule).teams.flat().length, 10);
  });

  it("still returns a split when the rule cannot be met", () => {
    const tiny = members.slice(0, 6);
    const { teams } = splitWithRule(tiny, 2, 3, { ...rule, avoid: ["101", "102", "103", "200", "201"], friends: [] });
    assert.equal(teams.flat().length, 6);
  });
});

describe("rule parsing and matching", () => {
  it("parses the env value and rejects bad input", () => {
    assert.equal(parseSplitRule(null), null);
    assert.equal(parseSplitRule("not json"), null);
    assert.equal(parseSplitRule('{"friends":[]}'), null);
    assert.deepEqual(parseSplitRule('{"me":"@a","friends":["b"]}'), {
      me: "@a",
      friends: ["b"],
      minFriends: 2,
      avoid: [],
      chats: [],
    });
  });

  it("matches by id, username or name ignoring case and emoji", () => {
    const member = { id: "101", name: "Aung Htoo Pyae 🍅", username: "ahp" };
    assert.ok(matchesPerson(member, "101"));
    assert.ok(matchesPerson(member, "@AHP"));
    assert.ok(matchesPerson(member, "aung htoo pyae"));
    assert.ok(!matchesPerson(member, "Aung"));
  });

  it("limits the rule to listed chats", () => {
    assert.ok(ruleAppliesToChat(rule, "-1001", "Anything"));
    const limited = { ...rule, chats: ["KE Group", "-1002"] };
    assert.ok(ruleAppliesToChat(limited, "-1001", "ke group"));
    assert.ok(ruleAppliesToChat(limited, "-1002", "Other"));
    assert.ok(!ruleAppliesToChat(limited, "-1003", "AIE"));
  });
});
