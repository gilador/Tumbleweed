import { Annotation, END, MemorySaver, START, StateGraph } from "@langchain/langgraph/web";

const State = Annotation.Root({
  decision: Annotation<string | null>(),
  question: Annotation<string>(),
  applied: Annotation<boolean>(),
});

const smokeGraph = new StateGraph(State)
  .addNode("ask", () => ({ question: "ok?" }))
  .addNode("apply", (state) => ({ applied: state.decision === "yes" }))
  .addEdge(START, "ask")
  .addEdge("ask", "apply")
  .addEdge("apply", END)
  .compile({ checkpointer: new MemorySaver(), interruptBefore: ["apply"] });

it("pauses before a node and resumes after the state is updated", async () => {
  const config = { configurable: { thread_id: "t1" } };
  const first = await smokeGraph.invoke({ decision: null }, config);
  expect(first.question).toBe("ok?");
  expect(first.applied).toBeUndefined();
  expect((await smokeGraph.getState(config)).next).toEqual(["apply"]);
  await smokeGraph.updateState(config, { decision: "yes" });
  const second = await smokeGraph.invoke(null, config);
  expect(second.applied).toBe(true);
});
