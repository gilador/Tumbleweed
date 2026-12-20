/** The chat panel's public surface. The app loads this module on demand; nothing imports it statically. */
export { createChatSession, type ChatDeps, type ChatSession } from "./session";
export { rulesParser, type ParseOptions, type Parser } from "./parser";
export type { Card, CardRow, ChatReply, NoticeCode, Question, QuestionOption, StoreChange } from "./types";
