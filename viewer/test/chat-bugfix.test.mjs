import { test } from "node:test";
import assert from "node:assert/strict";
import { chatEvent, publishUserMessage } from "../src/data.js";

for (const bugfix of [true, false, undefined]) {
  test(`chat publishes and reloads bugfix mode: ${bugfix}`, async () => {
    const published = [];
    const js = { publish: async (subject, data) => published.push({ subject, body: JSON.parse(data) }) };
    await publishUserMessage(js, "demo", { text: "hello", session: "req", round: 2, bugfix }, 42);
    assert.deepEqual(published.map((p) => p.subject), ["p.demo.chat.user", "p.demo.board.general.inbox"]);
    for (const { body } of published) {
      assert.equal(Object.hasOwn(body, "bugfix"), bugfix === true);
      if (bugfix) assert.equal(body.bugfix, true);
    }
    assert.equal(published[1].body.round, 2);
    const event = chatEvent({ string: () => JSON.stringify(published[0].body), seq: 1, time: new Date(42), subject: published[0].subject });
    assert.equal(event.bugfix, bugfix === true);
  });
}
