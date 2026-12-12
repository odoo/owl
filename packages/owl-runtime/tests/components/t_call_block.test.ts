import { mount, xml } from "../../src";
import { makeTestFixture } from "../helpers";

test("the removed t-call-block directive reports a compilation error", async () => {
  class Root {
    static template = xml`<div><t t-call-block="this.myBlock()"/></div>`;
  }
  await expect(mount(Root, makeTestFixture())).rejects.toThrow("t-call-block is not supported");
});
