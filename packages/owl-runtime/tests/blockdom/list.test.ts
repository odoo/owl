import { App, signal, xml } from "../../src";
import { makeTestFixture, waitScheduler } from "../helpers";

// Each case checks both the rendered order and the identity of every retained node.
const transitions = [
  ["", "123"],
  ["123", ""],
  ["12", "2"],
  ["12", "1"],
  ["1", "12"],
  ["45", "12345"],
  ["1245", "12345"],
  ["234", "12345"],
  ["12345", "345"],
  ["12345", "123"],
  ["12345", "1245"],
  ["1234", "2314"],
  ["123", "231"],
  ["1234", "1423"],
  ["1234", "4321"],
  ["12345", "41236"],
  ["145", "46"],
  ["245", "453"],
  ["12345678", "87654321"],
  ["012345", "432150"],
];

for (const [layout, template] of [
  ["single node", '<b t-foreach="this.ids()" t-as="id" t-key="id" t-out="id"/>'],
  [
    "multiple nodes",
    '<t t-foreach="this.ids()" t-as="id" t-key="id"><b t-out="id"/><i t-out="id"/></t>',
  ],
  ["only child", '<section><b t-foreach="this.ids()" t-as="id" t-key="id" t-out="id"/></section>'],
]) {
  describe(layout, () => {
    test.each(transitions)("%s → %s", async (before, after) => {
      class Root {
        static template = xml`${template}`;
        ids = signal([...before]);
      }
      const fixture = makeTestFixture();
      const app = new App();
      const root = await app.createRoot(Root).mount(fixture);
      const initial = [...fixture.querySelectorAll("b,i")].map((node) => ({
        node,
        id: node.textContent!,
      }));
      function check(ids: string) {
        expect(fixture.innerHTML).toBe(
          layout === "only child"
            ? "<section>" + [...ids].map((id) => `<b>${id}</b>`).join("") + "</section>"
            : [...ids]
                .map((id) => `<b>${id}</b>` + (layout === "multiple nodes" ? `<i>${id}</i>` : ""))
                .join("")
        );
      }
      check(before);
      root.ids.set([...after]);
      await waitScheduler();
      check(after);
      for (const { node, id } of initial) {
        const index = after.indexOf(id);
        if (index < 0) expect(node.isConnected).toBe(false);
        else expect(fixture.querySelectorAll(node.tagName)[index]).toBe(node);
      }
      app.destroy();
      expect(fixture.childNodes).toHaveLength(0);
    });
  });
}

test("moving nested lists keeps inner rows alive and updates their values", async () => {
  class Root {
    static template = xml`<t t-foreach="this.groups()" t-as="group" t-key="group.id">
      <b t-foreach="group.items" t-as="item" t-key="item" t-out="group.id + item"/>
    </t>`;
    groups = signal([
      { id: "a", items: [1, 2] },
      { id: "b", items: [1] },
    ]);
  }
  const fixture = makeTestFixture();
  const app = new App();
  const root = await app.createRoot(Root).mount(fixture);
  const [a, b, c] = fixture.querySelectorAll("b");
  root.groups.set([
    { id: "b", items: [1, 2] },
    { id: "a", items: [2] },
  ]);
  await waitScheduler();
  expect(fixture.textContent).toBe("b1b2a2");
  expect(fixture.firstChild).toBe(c);
  expect(fixture.querySelectorAll("b")[2]).toBe(b);
  expect(a.isConnected).toBe(false);
  app.destroy();
});
