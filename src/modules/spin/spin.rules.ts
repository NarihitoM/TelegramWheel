import { randomInt } from "node:crypto";
import { splitIntoTeams } from "./spin.service.js";
import type { Member, SpinResult } from "./spin.types.js";

type RandomInt = (max: number) => number;

/**
 * Each person is written as a Telegram user id ("123456789"), a username ("@name")
 * or a display name ("Hein Thu Aung"; case, emoji and punctuation are ignored).
 */
export interface SplitRule {
  me: string;
  friends: string[];
  minFriends: number;
  avoid: string[];
  /** Chat ids or chat titles the rule applies to; empty means every chat. */
  chats: string[];
}

const MAX_ATTEMPTS = 5000;

function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "") : [];
}

export function parseSplitRule(raw: string | null | undefined): SplitRule | null {
  if (!raw) {
    return null;
  }
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (typeof data.me !== "string" || data.me.trim() === "") {
      return null;
    }
    const minFriends = Number(data.minFriends ?? 2);
    return {
      me: data.me,
      friends: stringList(data.friends),
      minFriends: Number.isInteger(minFriends) && minFriends >= 0 ? minFriends : 2,
      avoid: stringList(data.avoid),
      chats: stringList(data.chats),
    };
  } catch {
    return null;
  }
}

export function matchesPerson(member: Member, token: string): boolean {
  const trimmed = token.trim();
  if (trimmed === member.id) {
    return true;
  }
  const username = member.username?.toLowerCase();
  if (username && trimmed.replace(/^@/, "").toLowerCase() === username) {
    return true;
  }
  const wanted = normalize(trimmed);
  return wanted !== "" && wanted === normalize(member.name);
}

export function ruleAppliesToChat(rule: SplitRule, chatId: string, chatTitle: string): boolean {
  if (rule.chats.length === 0) {
    return true;
  }
  const title = normalize(chatTitle);
  return rule.chats.some((chat) => chat.trim() === chatId || (normalize(chat) !== "" && normalize(chat) === title));
}

/**
 * Splits like splitIntoTeams, but reshuffles until the "me" member shares a group with
 * enough friends and none of the avoided members. If no shuffle satisfies the rule, the
 * closest one is used (avoiding people matters more than getting friends).
 */
export function splitWithRule(
  members: readonly Member[],
  teamCount: number,
  teamSize: number,
  rule: SplitRule | null,
  random: RandomInt = randomInt,
): SpinResult {
  const me = rule ? members.find((member) => matchesPerson(member, rule.me)) : undefined;
  if (!rule || !me) {
    return splitIntoTeams(members, teamCount, teamSize, random);
  }

  const others = members.filter((member) => member.id !== me.id);
  const friendIds = new Set(
    others.filter((member) => rule.friends.some((token) => matchesPerson(member, token))).map(({ id }) => id),
  );
  const avoidIds = new Set(
    others
      .filter((member) => !friendIds.has(member.id) && rule.avoid.some((token) => matchesPerson(member, token)))
      .map(({ id }) => id),
  );
  const targetFriends = Math.min(rule.minFriends, friendIds.size, teamSize - 1);

  let best: SpinResult | null = null;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const result = splitIntoTeams(members, teamCount, teamSize, random);
    const myTeam = result.teams.find((team) => team.some((member) => member.id === me.id)) ?? [];
    const friends = myTeam.filter((member) => friendIds.has(member.id)).length;
    const avoided = myTeam.filter((member) => avoidIds.has(member.id)).length;
    if (friends >= targetFriends && avoided === 0) {
      return result;
    }
    const score = -avoided * 1000 + Math.min(friends, targetFriends);
    if (score > bestScore) {
      best = result;
      bestScore = score;
    }
  }
  return best ?? splitIntoTeams(members, teamCount, teamSize, random);
}
