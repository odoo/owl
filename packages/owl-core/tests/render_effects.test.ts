import {
  ComputationFlags,
  createComputation,
  flushRenderEffects,
  invalidateComputation,
} from "../src/computations";

function renderEffect(depth: number, run: () => void) {
  const effect = createComputation(run, ComputationFlags.RENDER);
  effect.depth = depth;
  return () => invalidateComputation(effect);
}

test("new render work runs by depth and keeps insertion order within each depth", () => {
  const steps: string[] = [];
  const parent = renderEffect(0, () => steps.push("parent"));
  const sibling = renderEffect(1, () => steps.push("sibling"));
  const firstLeaf = renderEffect(2, () => steps.push("first leaf"));
  const secondLeaf = renderEffect(2, () => steps.push("second leaf"));
  const props = renderEffect(1, () => {
    steps.push("props");
    secondLeaf();
    sibling();
    parent();
  });
  const otherProps = renderEffect(1, () => steps.push("other props"));

  firstLeaf();
  props();
  otherProps();
  flushRenderEffects();
  expect(steps).toEqual(["props", "parent", "other props", "sibling", "first leaf", "second leaf"]);
});

test("a failed render still drains newly queued work before reporting the first error", () => {
  const steps: string[] = [];
  const leaf = renderEffect(2, () => steps.push("leaf"));
  const props = renderEffect(1, () => {
    steps.push("props");
    throw new Error("second failure");
  });
  const parent = renderEffect(0, () => {
    props();
    throw new Error("first failure");
  });

  leaf();
  parent();
  expect(flushRenderEffects).toThrow("first failure");
  expect(steps).toEqual(["props", "leaf"]);
});
