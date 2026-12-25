import { expect, test } from "bun:test";

import { createHistory } from "@/lib/history";

/** Undo and redo, apart from the provider that draws them. */

const state = (n: number) => ({ list: [n] });

test("the first state is the starting point, not a step", () => {
  const history = createHistory<{ list: number[] }>(50);
  history.record(state(0));
  expect(history.canUndo()).toBe(false);
  expect(history.undo()).toBeNull();
});

test("steps taken faster than they are drawn each take one step", () => {
  const history = createHistory<{ list: number[] }>(50);
  const states = [0, 1, 2, 3].map(state);
  states.forEach((each) => history.record(each));
  // No `record` in between: nothing has been drawn yet.
  expect(history.undo()).toBe(states[2]);
  expect(history.undo()).toBe(states[1]);
  expect(history.redo()).toBe(states[2]);
  expect(history.undo()).toBe(states[1]);
  expect(history.undo()).toBe(states[0]);
  expect(history.undo()).toBeNull();
});

test("drawing an undone state is not an edit, and the next edit is", () => {
  const history = createHistory<{ list: number[] }>(50);
  const [first, second, third] = [0, 1, 2].map(state);
  history.record(first);
  history.record(second);
  history.undo();
  // The commit hands back an object of its own around the same list.
  history.record({ ...first });
  expect(history.canRedo()).toBe(true);

  history.record(third);
  expect(history.canRedo()).toBe(false);
  expect(history.undo()?.list).toBe(first.list);
});

test("it holds only so many steps, and a reset forgets them", () => {
  const history = createHistory<{ list: number[] }>(2);
  [0, 1, 2, 3].forEach((n) => history.record(state(n)));
  expect(history.undo()?.list).toEqual([2]);
  expect(history.undo()?.list).toEqual([1]);
  expect(history.undo()).toBeNull();

  history.reset();
  expect(history.canRedo()).toBe(false);
  history.record(state(9));
  expect(history.canUndo()).toBe(false);
});

test("whoever subscribed hears of a change until they stop", () => {
  const history = createHistory<{ list: number[] }>(50);
  let heard = 0;
  const stop = history.subscribe(() => (heard += 1));
  const first = state(0);
  history.record(first);
  history.record({ ...first });
  expect(heard).toBe(1);
  stop();
  history.record(state(1));
  expect(heard).toBe(1);
});
